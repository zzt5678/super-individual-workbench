// Files that ship with a template or the sample skill (scripts/*, references/*, assets/*). Plain text, read-only.
// scale_check.py has NOT been run inside Blender (no Blender on the machine it was written on); see docs/skills.md.
export const SkillFileSamples={
 scaleCheck:String.raw`# scale_check.py · 跨项目模型导入尺度复核（设计所工作台的技能附带脚本）
#
# 未在 Blender 里实测。写这个脚本的电脑上没有 Blender，只做过 Python 语法检查，
# 以及不依赖 Blender 的判断部分（verdict）和工作台「模型尺度」核对（run_check）的对照测试。
# 第一次用之前，请在复制出来的 .blend 文件里试一次，核对打印的尺寸和 Blender 右侧面板里看到的一致。
#
# 做什么：读选中的对象（或用 --object 指定的对象）在场景里的包围盒尺寸，换算成毫米，
# 和核准宽度、项目容差比较，给出和工作台「模型尺度」核对相同的结论。
# 不联网、不写文件、不改场景：只读尺寸，把结果打印成一段 JSON。
#
# 用法一（不打开界面）：
#   blender --background 文件.blend --python scale_check.py -- --object 沙发 --actual 2000 --tolerance 5 --axis x
# 用法二（在 Blender 里）：选中对象，到 Scripting 工作区打开本文件，改下面三个默认值后运行。
#   结果打印在系统控制台（Windows：窗口 → 切换系统控制台；macOS：从终端启动 Blender 才看得到）。
#
# 输入都按毫米。缺核准宽度或容差时只列缺项，不下结论；不要拿旧项目的尺寸当核准值。

from argparse import ArgumentParser
from json import dumps
from sys import argv as ARGV, exit as leave
from decimal import Decimal, ROUND_HALF_UP

try:
    import bpy
    import mathutils
except ImportError:  # 不在 Blender 里：只能用 verdict() 做判断
    bpy = None
    mathutils = None

# 在 Blender 界面里运行时改这三个值（毫米）。命令行参数优先。
ACTUAL_MM = None      # 实物或图纸的核准宽度，例如 2000
TOLERANCE_MM = None   # 项目允许的宽度偏差，例如 5
AXIS = "x"            # 和核准宽度对应的轴：x、y 或 z

TOOL = "模型尺度"
FIELDS = [
    ("actual", "实物或图纸的核准宽度"),
    ("scene", "导入后场景中的实测宽度"),
    ("tolerance", "项目允许的宽度偏差"),
]
BAD_NUMBER = "要写纯数字，单位毫米，例如 1800；容差可以是 0"


def mm3(value):
    """按工作台的写法保留三位小数（和 JavaScript 的 toFixed(3) 一样，五入取大）。"""
    return Decimal(repr(float(value))).quantize(Decimal("0.001"), rounding=ROUND_HALF_UP)


def text(value):
    """数字按工作台的写法输出：2000、0.5，不带多余的 0。"""
    d = Decimal(value).normalize()
    s = format(d, "f")
    return "0" if s in ("-0", "") else s


def number(key, value):
    if isinstance(value, bool):
        raise ValueError(BAD_NUMBER)
    if isinstance(value, (int, float)):
        raw = text(mm3(value)) if isinstance(value, float) else str(value)
    elif isinstance(value, str):
        raw = value.strip()
    else:
        raise ValueError(BAD_NUMBER)
    head, _, tail = raw.partition(".")
    ok = head.isdigit() and 1 <= len(head) <= 7 and (tail == "" and "." not in raw or tail.isdigit() and 1 <= len(tail) <= 3)
    if not ok or not (Decimal(raw) > 0 or key == "tolerance"):
        raise ValueError(BAD_NUMBER)
    return Decimal(raw)


def verdict(actual=None, scene=None, tolerance=None):
    """和工作台 Practice.measures('模型尺度', …) 给出同样的结论。"""
    given = {"actual": actual, "scene": scene, "tolerance": tolerance}
    data, missing = {}, []
    for key, label in FIELDS:
        v = given[key]
        if v is None or str(v).strip() == "":
            missing.append(label + "（" + key + "）")
            continue
        data[key] = number(key, v)
    out_data = {k: float(v) if v != v.to_integral_value() else int(v) for k, v in data.items()}
    if missing:
        return {"tool": TOOL, "data": out_data, "missing": missing, "status": "待补数据",
                "line": "缺少" + "、".join(missing) + "，不能给出是否满足的结论。"}
    a, s, t = data["actual"], data["scene"], data["tolerance"]
    delta = abs(a - s).quantize(Decimal("0.001"), rounding=ROUND_HALF_UP)
    return {"tool": TOOL, "data": out_data, "missing": missing,
            "status": "超出项目容差" if delta > t else "在本项容差内",
            "line": "核准 " + text(a) + " mm，导入后 " + text(s) + " mm，差值 " + text(delta) + " mm。项目容差 " + text(t) + " mm。核对单位、对象变换和另外两轴后再决定是否重导。"}


def measure(objects, axis):
    """场景里的尺寸（毫米）：世界坐标下的包围盒，以及各对象自身的尺寸。"""
    unit = bpy.context.scene.unit_settings
    to_mm = float(unit.scale_length or 1.0) * 1000.0
    lo, hi = [float("inf")] * 3, [float("-inf")] * 3
    local = []
    notes = []
    # 只选了父级空物体（或别的没有几何体的对象）时，量它下面所有带几何体的子对象，桌子才量得对。
    picked = []
    for obj in objects:
        if obj.type in ("MESH", "CURVE", "SURFACE", "META", "FONT"):
            picked.append(obj)
            continue
        kids = [c for c in getattr(obj, "children_recursive", []) if c.type in ("MESH", "CURVE", "SURFACE", "META", "FONT")]
        if kids:
            notes.append(obj.name + " 是 " + obj.type + "，没有几何体，量的是它下面的 " + str(len(kids)) + " 个子对象")
            picked.extend(kids)
        else:
            notes.append(obj.name + " 是 " + obj.type + "，下面也没有带几何体的子对象，量出来的尺寸不能代表实物")
            picked.append(obj)
    objects = list(dict.fromkeys(picked))
    for obj in objects:
        for corner in obj.bound_box:
            p = obj.matrix_world @ mathutils.Vector(corner)
            for i in range(3):
                lo[i] = min(lo[i], p[i])
                hi[i] = max(hi[i], p[i])
        local.append({"name": obj.name, "mm": [round(v * to_mm, 3) for v in obj.dimensions],
                      "scale": [round(v, 4) for v in obj.scale],
                      "parent": obj.parent.name if obj.parent else ""})
    world = [round((hi[i] - lo[i]) * to_mm, 3) for i in range(3)]
    if unit.system == "NONE" or abs(float(unit.scale_length or 1.0) - 1.0) > 1e-9:
        notes.append("场景单位是 " + unit.system + "，单位比例 " + str(unit.scale_length) + "，先确认导入时的单位设置")
    for item in local:
        if any(abs(v - 1.0) > 1e-4 for v in item["scale"]):
            notes.append(item["name"] + " 带缩放 " + str(item["scale"]) + "，在副本里核对后再应用")
        if item["parent"]:
            notes.append(item["name"] + " 有父级 " + item["parent"] + "，父级的缩放会算进世界尺寸")
    if len(objects) == 1 and any(abs(world[i] - local[0]["mm"][i]) > 0.5 for i in range(3)):
        notes.append("世界尺寸和对象自身尺寸不一致，对象可能有旋转或父级缩放")
    notes.append("另外两轴也要和实物核对，单轴一致不能说明整件正确")
    return world, local, notes


def args_after_dashes(argv):
    return argv[argv.index("--") + 1:] if "--" in argv else []


def main(argv):
    parser = ArgumentParser(prog="scale_check.py", description="跨项目模型导入尺度复核（只读）")
    parser.add_argument("--object", action="append", default=[], help="对象名，可以写多次；不写就用选中的对象")
    parser.add_argument("--actual", default=ACTUAL_MM, help="实物或图纸的核准宽度（毫米）")
    parser.add_argument("--tolerance", default=TOLERANCE_MM, help="项目允许的宽度偏差（毫米）")
    parser.add_argument("--axis", default=AXIS, choices=["x", "y", "z"], help="和核准宽度对应的轴")
    opts = parser.parse_args(args_after_dashes(argv))
    if bpy is None:
        print(dumps({"error": "这个脚本要在 Blender 里运行；不在 Blender 里时只能用 verdict() 判断"}, ensure_ascii=False))
        return 2
    scene = bpy.context.scene
    if opts.object:
        objects = [scene.objects.get(name) for name in opts.object]
        lost = [name for name, obj in zip(opts.object, objects) if obj is None]
        if lost:
            print(dumps({"error": "场景里找不到对象：" + "、".join(lost)}, ensure_ascii=False))
            return 2
    else:
        objects = list(getattr(bpy.context, "selected_objects", []) or [])
    scene_mm = None
    extra = {"objects": [o.name for o in objects], "axis": opts.axis}
    if objects:
        world, local, notes = measure(objects, opts.axis)
        scene_mm = world["xyz".index(opts.axis)]
        extra.update({"world_mm": world, "local": local, "notes": notes})
    try:
        result = verdict(opts.actual, scene_mm, opts.tolerance)
    except ValueError as e:
        print(dumps({"error": str(e)}, ensure_ascii=False))
        return 2
    result["blender"] = extra
    print(dumps(result, ensure_ascii=False, indent=1))
    return 0


if __name__ == "__main__":
    code = main(ARGV)
    if bpy is None or bpy.app.background:
        leave(code)
`,
 scaleCheckNote:"Blender 里运行的只读尺寸核对脚本：读选中对象的尺寸，和核准宽度、容差比较，结论和「模型尺度」核对一致。未在 Blender 里实测，第一次用请在副本里核对。"
}
// Product-maintained patterns. They do not become a customer's company knowledge by default.
export const Starters=[
 {id:'dining',rev:1,signals:[['餐桌','餐区','餐厅','椅背','就座','拉椅'],['门扇','开启','开柜','柜门','移门','净距','转轴','开门']],purpose:'设计方案',tool:'餐区净距',title:'餐区开柜与就座冲突复核',
  match:'餐区净距、餐桌落位、开柜冲突、拉椅空间、餐厅复尺',exclude:'只看配色、纯灯光、风格灵感',
  trigger:'餐桌紧邻柜体，方案要核对同时就座和开门时的使用空间。',
  method:'在同一截面叠合门扇扫过的区域、使用中椅背的投影与实际需要的通道。分别画出餐时取物和收椅储物两种状态。只对同时占用且在同一截面的投影求剩余净距。若发生碰撞，比较移桌和改变开启方式各自牺牲的功能。',
  guard:'错位、不同时使用或投影方向不同，不做直接扣减。缺少实测值和项目约定时，列出需要复尺的位置，不套用其他项目阈值。',
  verify:'出示采用的截面、使用状态、实测值、差额与替代办法。由主案检查轨迹图或实物放样后确认。'},
 {id:'model-audit',rev:1,signals:[['模型','导入','网格','Blender','几何体'],['大小','尺度','缩放','比例','单位','尺寸','超差']],purpose:'Blender 建模',tool:'模型尺度',title:'跨项目家具模型尺度复核',
  match:'模型导入、导入比例、尺度复核、导入尺寸、复用家具',exclude:'只换材质、仅做渲染、只改命名',
  trigger:'在另一个场景复用有实物或签样基准的家具时，辨别偏差来自单位、父对象还是几何体。',
  method:'先在原件副本上标出与核准尺寸对应的基准轴和端点。记录源文件单位、场景单位与导入设置，核对父子层级的缩放。将同一方向的场景实测值换算到毫米。超差先回查单位与对象关系，不把单个比例套给整组家具和灯光。',
  guard:'没有核准物理尺寸、轴向不一致或只有透视截图时不推导缩放系数。不要改原模型。单轴通过不代表整件可交付。',
  verify:'保留导入前后基准图、三轴复测值和贴图依赖。先在副本复测，再由建模负责人决定是否替换。',files:[{path:'scripts/scale_check.py',from:'scaleCheck',note:'scaleCheckNote'}]},
 {id:'finish-study',rev:1,signals:[['材质','木色','色彩','饰面','亮度','纹理','光泽','石材','样板','反光'],['对照','样板','退回','太重','明暗','获选','签样','改稿','主次','对比','打样','定稿','否决']],purpose:'效果图',tool:'专业判断',title:'把签样意见转成材质主次对照',
  match:'材质主次、材质复现、样板对照、风格迁移、材质改稿',exclude:'只改尺寸、询价、只换镜头、施工算量',
  trigger:'已知至少一份获选或被否定的样板意见，需要判断旧项目的材质关系怎样迁移到新空间。',
  method:'将“显得太重”等评价对回具体版本，拆开可见面积、明暗对比、纹理尺度、反光四个因素。标清哪些是主案观察、哪些只是猜想。锁定机位、曝光和主要光源，围绕一个争议因素只做一组单变量对照。写出两个结果各自支持或否定的解释，再决定保留什么关系。',
  guard:'两版同时改了灯光和材质时不能归因。没有图像或对照说明，不声称看过图。单一客户的喜恶仅留在该项目。没有签样依据时只能提出验证方案。',
  verify:'列出旧稿与选定版本编号、本次固定项和唯一变量，附主案或客户确认依据。明确哪些规则不能跨项目复用。'},
 {id:'sightline',rev:1,signals:[['坐下','坐姿','常坐','入座','椅背'],['景物','树','窗','借景','遮挡','视线','庭院']],purpose:'效果图',tool:'专业判断',title:'从坐姿复核借景与遮挡',
  match:'庭院借景、庭院视线、坐姿视点、景观遮挡',exclude:'只改夜景、只看色调、纯软装报价',
  trigger:'空间的核心景物要从实际常坐位置可见，需要复核家具、窗台与窗框的遮挡。',
  method:'分别标出入口与常坐位置，记录视点依据、目标景物和遮挡物。锁定镜头与曝光，围绕靠背高度或座位位置一次只改变一个变量。对照可见范围、通行与隐私，保留哪个位置受益、哪个位置受损的判断。',
  guard:'缺少实测窗台、视点或现场资料时，只列待测点和取景计划。站立视角不能代表坐姿，旧案高度不沿用。',
  verify:'附两组同视点对照与遮挡发生的位置，写清舍弃方案的理由和现场核验结果。'}
]

// Industry lessons (FLY-12): ready-made lesson records. 采用 turns one into the firm's own lesson (sk-adopt, source kind template).
// examples/行业经验模板.json is the same list without rev, for people who import lessons by hand; a test keeps both equal.
export const IndustryLessons=[
 {"id":"site-measure","kind":"节点检查","title":"量房：一次量全，现场拍照对上编号","text":"量房时按房间顺序量全尺寸、标高和现有管线位置，每个尺寸都有照片对上编号，回所里不用再跑第二趟。","when":"第一次上门量房，或拆改后复尺。","do":["按进门顺序逐个房间量：墙长、净高、门窗洞口宽高和离地高度、梁柱位置","把现有水电位置（插座、开关、给排水口、燃气表、空调孔、配电箱）画在草图上并量定位","每个房间拍四个方向的照片和天花、地面各一张，照片编号写在草图对应位置","量对角线，判断房间方不方；墙面和地面明显不平的地方单独记下","当天回所里把草图整理成电子版，缺的尺寸当天列出来"],"dont":["不要只量总长不量洞口和梁，出图时最容易漏的就是这几个","不要凭记忆补尺寸，缺了就标「待复尺」","不要把物业或开发商图纸上的尺寸当实测值"],"checklist":["每个房间四面墙长度和净高","门窗洞口宽、高、离地高度","梁、柱、包管位置和尺寸","水电点位与定位尺寸","照片编号与草图对上","缺项清单已列出"],"tags":["量房","复尺","现场测量","上门量尺"],"rev":1},
 {"id":"first-meeting","kind":"话术","title":"首次沟通：先问清楚再谈方案","text":"第一次和客户见面，先按固定提纲问清楚家里几口人、怎么生活、预算和时间，再谈风格和方案。","when":"客户第一次来所里或第一次上门见面。","do":["先问常住人口、年龄、作息、有没有老人小孩宠物，以后会不会变","问每个空间平时怎么用：在哪吃饭、在哪工作、收纳最头疼的是什么","问预算范围，并说明预算里包不包括家具家电和软装","问希望什么时候入住，有没有不能动的时间点","问以前装修最不满意的地方，以及家里谁最后拍板","结束前把听到的要点复述一遍，请客户确认"],"dont":["不要一见面就拿作品集推风格","不要在没看现场前报总价","不要只听一个人的意见，拍板的人不在场时约下一次"],"checklist":["常住人口和生活习惯","各空间用途与收纳痛点","预算范围及包含内容","期望入住时间","拍板的人是谁","要点已复述并确认"],"tags":["首次沟通","客户沟通","问诊","需求了解"],"rev":1},
 {"id":"quote-items","kind":"报价","title":"报价单必含项：每一项都能对上图纸","text":"报价单每一项都写清楚做法、材料品牌型号或档次、单位、数量和对应图纸编号，客户能对着图看懂。","when":"出正式报价单，或报价改版之前。","do":["按空间或按工种分组，每一项写清做法、材料、单位、工程量、单价","工程量按图纸算，注明对应的图纸编号","单列不在报价内的项目（比如家电、窗帘、后期保洁），避免客户以为都包了","写明报价有效期和按实结算的项目怎么算","改版时在报价单上标出和上一版不同的行"],"dont":["不要用「一项」「若干」代替工程量","不要把不同档次的材料混在一个单价里","不要口头答应「送」的东西不写进报价单"],"checklist":["每项都有做法、材料、单位、数量、单价","工程量对应图纸编号","不含项目已单列","有效期和按实结算项已写明","改版处已标出"],"tags":["报价","报价单","预算","工程量"],"rev":1},
 {"id":"change-order","kind":"报价","title":"增项与变更：先签变更单再动手","text":"施工中客户要加项或改做法，先出一张变更单写清楚改什么、多少钱、影响几天，客户签字后再施工。","when":"客户在施工中提出加项、减项或改做法。","do":["当天记下客户原话和提出的时间","出变更单：改动内容、对应位置、增减金额、对工期的影响","客户确认后再通知现场，变更单编号写进施工日志","减项同样出变更单，金额写清楚","每月把变更单汇总一次发给客户"],"dont":["不要先做了再补单","不要只在聊天工具里说一句「好的，加上」就算确认","不要把几个变更合成一个总价，客户会看不懂"],"checklist":["客户原话和时间已记录","变更单写明内容、位置、金额、工期影响","客户已确认","现场已收到通知"],"tags":["增项","变更","变更单","加项","减项"],"rev":1},
 {"id":"material-order","kind":"供应商与材料","title":"材料下单前：型号、色号、数量三对","text":"下单前对照图纸和签样把型号、色号、规格、数量再核一遍，并按施工顺序约好到货时间。","when":"给供应商下单之前，尤其是定制和有色差的材料。","do":["对照签样核对型号、色号、批次要求","数量按图纸算，再按材料特点加合理损耗，并写明损耗按多少算","和现场确认到货时间、卸货位置、谁来收货","下单信息发给供应商后请对方回传确认单","确认单存进项目资料"],"dont":["不要按口头描述下单，一律以签样和型号为准","不要分批随意下单，同一面墙的瓷砖、石材尽量同一批","不要在现场还没完成前置工序时让材料提前到场堆放"],"checklist":["型号、色号、规格与签样一致","数量与损耗已核","到货时间与收货人已约好","供应商确认单已收回并存档"],"tags":["材料下单","订货","供应商","色差","到货"],"rev":1},
 {"id":"sample-sign","kind":"供应商与材料","title":"签样与留样：客户认可的那一块要留住","text":"主要饰面材料让客户看实物小样签字确认，所里和现场各留一块，到货时拿来对色。","when":"确定墙地面、柜体饰面、涂料颜色等主要材料时。","do":["在自然光下给客户看实物小样，不只看效果图和手机照片","小样背面写项目名、位置、日期，客户签字","所里留一块，现场留一块","到货后拿留样在同样光线下对比，有差异当场拍照反馈"],"dont":["不要用电脑或手机屏幕上的颜色代替实物确认","不要只留照片不留实物","不要到货后不对色就直接上墙"],"checklist":["客户看过实物小样","小样已标注并签字","所里与现场各留一块","到货已对色"],"tags":["签样","留样","样板","对色","材料确认"],"rev":1},
 {"id":"kickoff","kind":"节点检查","title":"开工交底：图纸、做法、联系人一次讲清","text":"开工前在现场和工长、各工种负责人过一遍图纸、关键做法、成品保护和联系人，交底内容留记录。","when":"项目开工当天或开工前一天。","do":["在现场对照图纸逐个空间讲：拆什么、砌什么、哪些地方有特殊做法","把容易出错的位置（插座高度、柜体预留、地面高差）单独指出来","说明成品保护要求：门窗、地漏、已有家具怎么保护","确定现场联系人和遇到图纸对不上时先找谁","交底完成后拍照、写交底记录，请工长确认"],"dont":["不要只把图纸发群里就算交底","不要让现场按「以前的习惯」处理图上没写清的地方","不要在交底时临时改设计，改动走变更"],"checklist":["图纸逐空间过完","关键位置已单独指出","成品保护要求已说明","联系人和问题上报方式已确定","交底记录已留存"],"tags":["开工","交底","开工交底","施工交底"],"rev":1},
 {"id":"concealed-check","kind":"节点检查","title":"隐蔽工程封板前：先拍照留底再封","text":"水电管线和防水做完、封板封地之前，逐个点位拍照量尺留底，客户或主案确认后再封。","when":"水电改造、防水完成，准备封墙、封顶、铺地之前。","do":["对照水电图核对每个点位的位置和高度","每面墙拍全景加局部，照片里放卷尺读得出定位尺寸","防水按约定做闭水，记录开始和结束时间、有没有渗漏","把照片按房间整理进项目资料，交付时一并给客户","请客户或主案到场或看照片确认后再进入下一道工序"],"dont":["不要封完了再补拍","不要只拍近景，没有参照的照片以后找不到位置","不要跳过闭水直接铺砖"],"checklist":["点位与水电图一致","每面墙有带尺寸的照片","闭水记录完整","照片已归档到项目","已确认可以封板"],"tags":["隐蔽工程","水电验收","闭水","封板","节点验收"],"rev":1},
 {"id":"custom-cabinet","kind":"数值核对","title":"定制柜下单前复尺：按完成面量","text":"定制柜、门、移门在墙面和地面完成后再复尺下单，按完成面尺寸出下单图，并核对开启和插座位置。","when":"定制柜体、木门、移门下单前。","do":["等墙面、地面、吊顶完成面做好再复尺","量宽、高、深各取上中下三处，按最小值出下单图","核对柜门、抽屉开启时会不会碰到门套、开关、空调出风口","核对柜内插座、灯带走线和预留孔位置","下单图请主案确认后再发工厂"],"dont":["不要按毛坯尺寸下单","不要只量一处就下单","不要等柜子到了再考虑插座和灯线"],"checklist":["完成面已做好","宽高深各量三处","开启范围不冲突","插座与走线已预留","下单图已确认"],"tags":["定制柜","复尺","下单图","柜体","移门"],"rev":1},
 {"id":"milestone-acceptance","kind":"节点检查","title":"节点验收：按清单走，问题当场记下","text":"每个施工节点验收都按同一份清单走，发现的问题当场拍照、写清位置和整改期限，下次验收先看整改。","when":"水电、泥瓦、木作、油漆等节点完成时。","do":["验收前把上一节点的整改项拿出来，先逐条看是否改好","按清单逐个空间检查，问题拍照并写清楚位置","每条问题写明谁整改、什么时候改好","验收结论分成通过、整改后通过、不通过三种","验收记录发给客户和工长各一份"],"dont":["不要只口头说「这里改一下」","不要整改没确认就进入下一道工序","不要把多个问题合成一句话，后面没法逐条销项"],"checklist":["上次整改项已逐条核对","每个问题有照片和位置","整改责任人和期限已写明","验收结论已给出","记录已发给客户和工长"],"tags":["节点验收","验收","整改","施工检查"],"rev":1},
 {"id":"final-before-payment","kind":"节点检查","title":"尾款前验收：和客户一起按清单过一遍","text":"收尾款前约客户到现场，按清单逐个房间过一遍，问题写进销项单，改完再收尾款。","when":"竣工、准备收尾款之前。","do":["提前一天自查一遍，把明显问题先处理","和客户一起逐个房间看：门窗开关、柜门抽屉、水电通电通水、墙地面","客户提出的问题当场写进销项单，写清楚整改时间","整改完成后请客户确认销项","交钥匙、交资料和收尾款放在同一次完成"],"dont":["不要让客户自己去发现问题","不要在销项没完成时催尾款","不要把客户提的问题只记在脑子里"],"checklist":["内部自查已完成","门窗、柜体、五金逐个试过","水电通电通水试过","销项单已写并确认","钥匙和资料已交接"],"tags":["竣工验收","尾款","销项","收尾"],"rev":1},
 {"id":"handover-pack","kind":"通用做法","title":"交付资料包：让客户以后找得到","text":"交付时给客户一份资料包：竣工图、隐蔽工程照片、主要材料清单与供应商联系方式、保修说明和使用注意事项。","when":"项目交付、交钥匙时。","do":["整理竣工图，标出和原设计不同的地方","附上隐蔽工程照片，按房间排好","列出主要材料和家具的品牌型号、色号、购买渠道和售后电话","写一页使用注意事项（比如木地板保养、石材清洁、地漏清理）","资料包同时存一份在所里的项目资料里"],"dont":["不要只给效果图不给竣工图","不要把供应商联系方式只存在员工个人手机里","不要交付后才去补整理"],"checklist":["竣工图","隐蔽工程照片","材料与家具清单及售后联系方式","保修与使用说明","所里已存档一份"],"tags":["交付","交付资料","竣工资料","保修","软装清单"],"rev":1},
 {"id":"client-weekly","kind":"话术","title":"每周给客户一条进度消息","text":"施工期间每周固定一天给客户发一条进度：这周做了什么、下周做什么、需要客户决定什么，附几张照片。","when":"项目施工期间，每周固定一天。","do":["固定在每周同一天发，客户会形成预期","三段写：本周完成、下周计划、需要你确认的事","需要客户决定的事写清楚截止时间和不按时决定会影响什么","附 3 到 6 张能看出进度的照片","有延误主动说明原因和新的时间"],"dont":["不要等客户来问才说进度","不要只发照片不写说明","不要把坏消息藏到最后才说"],"checklist":["本周完成","下周计划","待客户确认的事和截止时间","进度照片","延误说明（如有）"],"tags":["客户沟通","进度汇报","周报","进度"],"rev":1},
 {"id":"client-change-mind","kind":"话术","title":"客户临时改主意：先说清影响再答应","text":"客户在已确认的方案上临时改主意时，先复述他要改什么，再说明对费用、工期和已下单材料的影响，让他自己选。","when":"客户推翻已确认的方案或材料。","do":["先复述：您是想把哪里改成什么，对吗","说清楚三个影响：要不要加钱、要多几天、已经下单的材料怎么办","给两个选项：照改，或者保持原样换一种方式解决他担心的问题","客户选定后走变更单"],"dont":["不要当场直接答应「没问题」","不要当场拒绝或表现出不耐烦","不要只说「改不了」而不说为什么"],"checklist":["已复述客户要改的内容","费用、工期、已下单材料的影响已说明","客户已选择","已走变更单"],"tags":["客户沟通","改需求","改方案","变更"],"rev":1},
 {"id":"render-revision","kind":"通用做法","title":"效果图改稿：机位和灯光不变，一次只改一处","text":"效果图改材质或颜色时固定机位、灯光和曝光，一次只改一个地方，客户才能看出差别。","when":"客户对效果图提出修改，尤其是改材质、改颜色。","do":["保存上一版的机位、灯光、曝光参数","改稿时只动客户提到的那一处，其他保持不变","新旧两版并排给客户看，标出改了哪里","客户定下后，把最终参数和材质记在项目资料里"],"dont":["不要改材质的同时换角度或调灯光","不要一次改很多处让客户自己找","不要只发新图不附旧图"],"checklist":["机位、灯光、曝光与上一版一致","只改了客户提到的地方","新旧对比已附上","最终参数已存档"],"tags":["效果图","改稿","渲染","材质对比"],"rev":1},
 {"id":"payment-node","kind":"合同条款","title":"付款节点写成看得见的完成状态","text":"合同里的付款节点写成现场看得见、能验收的完成状态，每次收款前先发对应节点的验收记录。","when":"起草或修改设计、施工合同的付款约定时。","do":["每个付款节点对应一个能验收的状态，比如「水电节点验收通过」","收款前把对应节点的验收记录和照片发给客户","变更单的金额写明在哪个节点一起结算","合同条款以双方签字的版本为准，改动另签补充约定"],"dont":["不要写「施工过半」这类说不清的节点","不要在节点没验收时先收款","不要把口头约定的付款方式当作合同内容"],"checklist":["每个付款节点都能验收","收款前已发验收记录","变更金额的结算节点已写明"],"tags":["合同","付款节点","收款","尾款"],"rev":1}
]
