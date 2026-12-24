# scale_check.py · 跨项目模型导入尺度复核（设计所工作台的技能附带脚本）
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
