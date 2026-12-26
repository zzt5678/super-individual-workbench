// Minimal offline macOS launcher. The workbench remains a regular authenticated local web application.
#import <Cocoa/Cocoa.h>
#ifdef STUDIO_LINKED
#import <CommonCrypto/CommonDigest.h>
static BOOL verifiedRuntime(NSURL *url) {
    NSData *bytes=[NSData dataWithContentsOfURL:url options:NSDataReadingMappedIfSafe error:nil];
    if(!bytes || bytes.length!=122846176)return NO;
    unsigned char digest[CC_SHA256_DIGEST_LENGTH];
    CC_SHA256(bytes.bytes,(CC_LONG)bytes.length,digest);
    NSMutableString *result=[NSMutableString string];
    for (unsigned int i=0;i<sizeof(digest);i++)[result appendFormat:@"%02x",digest[i]];
    return [result isEqualToString:@"83f766c7d54f39f0f8f99bf6ae4364c1db505399c2fb270155d3d975d2789c37"];
}
#endif
@interface StudioLauncher : NSObject<NSApplicationDelegate>
@property (strong) NSTask *service;
@property (strong) NSPipe *requests;
@property (strong) NSPipe *answers;
@property (strong) NSStatusItem *icon;
@property (strong) NSMutableData *received;
@property BOOL quitting;
@property BOOL ready;
@end
@implementation StudioLauncher
- (void)showProblem {
    if(self.quitting)return;
    self.quitting=YES;
    NSAlert *alert=[NSAlert new];
    alert.messageText=@"工作台未能启动或已退出";
    alert.informativeText=@"请确认安装包完整、用户目录可写，或重新打开应用。本机资料仍保留。";
    [alert addButtonWithTitle:@"关闭"];
    [NSApp activateIgnoringOtherApps:YES];
    [alert runModal];
    [NSApp terminate:nil];
}
- (void)show:(id)sender {
    if(!self.ready || self.quitting)return;
    @try { [self.requests.fileHandleForWriting writeData:[@"open\n" dataUsingEncoding:NSUTF8StringEncoding]]; }
    @catch(NSException *e){[self showProblem];}
}
#ifdef STUDIO_CHAT
// Reuse the existing Chrome page on reopen. Never request automation access:
// if unavailable the live page receives a focus event and Chrome comes forward.
- (void)focusWorkbench {
    NSRunningApplication *chrome=[NSRunningApplication runningApplicationsWithBundleIdentifier:@"com.google.Chrome"].firstObject;
    if(!chrome)return;
    [chrome activateWithOptions:0];
    NSAppleEventDescriptor *target=[NSAppleEventDescriptor descriptorWithBundleIdentifier:@"com.google.Chrome"];
    if(AEDeterminePermissionToAutomateTarget(target.aeDesc,typeWildCard,typeWildCard,false)!=noErr)return;
    NSString *script=@"tell application id \"com.google.Chrome\"\n"
        "repeat with w in windows\n"
        "repeat with i from 1 to count of tabs of w\n"
        "if URL of tab i of w starts with \"http://127.0.0.1:16229/\" then\n"
        "set active tab index of w to i\n"
        "set index of w to 1\n"
        "activate\n"
        "return\n"
        "end if\nend repeat\nend repeat\nend tell";
    [[[NSAppleScript alloc] initWithSource:script] executeAndReturnError:NULL];
}
#endif
- (void)receivedData:(NSData *)chunk {
    if(self.quitting || !chunk.length)return;
    [self.received appendData:chunk];
    if(self.received.length>4096){[self showProblem];return;}
    NSData *sep=[@"\n" dataUsingEncoding:NSUTF8StringEncoding];
    while(self.received.length){
        NSRange r=[self.received rangeOfData:sep options:0 range:NSMakeRange(0,self.received.length)];
        if(r.location==NSNotFound)return;
        NSString *line=[[NSString alloc] initWithData:[self.received subdataWithRange:NSMakeRange(0,r.location)] encoding:NSUTF8StringEncoding];
        [self.received replaceBytesInRange:NSMakeRange(0,NSMaxRange(r)) withBytes:NULL length:0];
#ifdef STUDIO_CHAT
        if([line isEqualToString:@"ready"]){self.ready=YES;continue;}
        if([line isEqualToString:@"focus"]){self.ready=YES;[self focusWorkbench];continue;}
#endif
        NSURLComponents *parts=[NSURLComponents componentsWithString:line];
        if(![parts.scheme isEqualToString:@"http"]||![parts.host isEqualToString:@"127.0.0.1"]||!parts.port||parts.user||parts.password||
           ![parts.path isEqualToString:@"/__enter"]||parts.queryItems.count!=1||![parts.queryItems[0].name isEqualToString:@"code"]||parts.queryItems[0].value.length<16){[self showProblem];return;}
        self.ready=YES;
        NSWorkspace *workspace=NSWorkspace.sharedWorkspace;
        NSURL *chrome=[workspace URLForApplicationWithBundleIdentifier:@"com.google.Chrome"];
        if(chrome){
            NSURL *target=parts.URL;
            [workspace openURLs:@[target] withApplicationAtURL:chrome configuration:NSWorkspaceOpenConfiguration.configuration
                completionHandler:^(NSRunningApplication *app,NSError *err){if(err)[workspace openURL:target];}];
        }else [workspace openURL:parts.URL];
    }
}
- (void)applicationDidFinishLaunching:(NSNotification *)notification {
    self.icon=[NSStatusBar.systemStatusBar statusItemWithLength:NSVariableStatusItemLength];
#ifdef STUDIO_CHAT
    self.icon.button.title=@"老板工作台";
#else
    self.icon.button.title=@"工作台";
#endif
    NSMenu *menu=[NSMenu new];
    NSMenuItem *open=[[NSMenuItem alloc] initWithTitle:@"打开工作台" action:@selector(show:) keyEquivalent:@"o"];
    open.target=self;
    [menu addItem:open];
    [menu addItem:NSMenuItem.separatorItem];
    [menu addItemWithTitle:@"退出并停止本机服务" action:@selector(terminate:) keyEquivalent:@"q"];
    self.icon.menu=menu;
    self.received=[NSMutableData new];self.requests=[NSPipe pipe];self.answers=[NSPipe pipe];
    NSURL *bundle=NSBundle.mainBundle.bundleURL;
#ifdef STUDIO_LINKED
    NSURL *node=[NSURL fileURLWithPath:[NSHomeDirectory() stringByAppendingPathComponent:@"Applications/设计所工作台-新机试用.app/Contents/Helpers/node"]];
    if(!verifiedRuntime(node)){[self showProblem];return;}
#else
    NSURL *node=[bundle URLByAppendingPathComponent:@"Contents/Helpers/node"];
#endif
    NSURL *web=[NSBundle.mainBundle.resourceURL URLByAppendingPathComponent:@"studio/程序"];
    self.service=[NSTask new];self.service.executableURL=node;
    self.service.arguments=@[[[web URLByAppendingPathComponent:@"src/desktop.mjs"] path]];
#ifdef STUDIO_CHAT
    if([NSProcessInfo.processInfo.arguments containsObject:@"--reuse-tab"]){
        self.service.arguments=[self.service.arguments arrayByAddingObject:@"--reuse-tab"];
    }
#endif
    self.service.currentDirectoryURL=web;
    self.service.environment=@{@"HOME":NSHomeDirectory(),@"TMPDIR":NSTemporaryDirectory(),@"LANG":@"en_US.UTF-8",@"PATH":@"/usr/bin:/bin:/usr/sbin:/sbin"};
    self.service.standardInput=self.requests;self.service.standardOutput=self.answers;
    self.service.standardError=NSFileHandle.fileHandleWithNullDevice;
    __weak StudioLauncher *weak=self;
    self.answers.fileHandleForReading.readabilityHandler=^(NSFileHandle *reader){
      NSData *bytes=reader.availableData;
      if(!bytes.length){reader.readabilityHandler=nil;return;}
      dispatch_async(dispatch_get_main_queue(), ^{[weak receivedData:bytes];});
    };
    self.service.terminationHandler=^(NSTask *t){dispatch_async(dispatch_get_main_queue(), ^{[weak showProblem];});};
    NSError *err=nil;
    if(![self.service launchAndReturnError:&err])[self showProblem];
}
- (BOOL)applicationShouldHandleReopen:(NSApplication *)sender hasVisibleWindows:(BOOL)flag {
    [self show:nil];return YES;
}
- (void)applicationWillTerminate:(NSNotification *)notification {
    self.quitting=YES;
    self.answers.fileHandleForReading.readabilityHandler=nil;
    @try {
        if(self.service.running)[self.requests.fileHandleForWriting writeData:[@"stop\n" dataUsingEncoding:NSUTF8StringEncoding]];
        [self.requests.fileHandleForWriting closeFile];
    }@catch(NSException *e){}
}
@end
int main(int argc,const char *argv[]){
    @autoreleasepool {
        NSApplication *app=NSApplication.sharedApplication;
        if (argc==2 && strcmp(argv[1],"--select-snapshot")==0) {
            [app setActivationPolicy:NSApplicationActivationPolicyAccessory];
            NSOpenPanel *panel=[NSOpenPanel openPanel];
            panel.title=@"选择已授权的只读资料目录";
            panel.message=@"选择含 snapshot-manifest.json 的静态快照。不会访问聊天工具应用或账号。";
            panel.canChooseDirectories=YES;panel.canChooseFiles=NO;panel.allowsMultipleSelection=NO;
            panel.canCreateDirectories=NO;
            [app activateIgnoringOtherApps:YES];
            if([panel runModal]==NSModalResponseOK) {
                NSData *name=[panel.URL.path dataUsingEncoding:NSUTF8StringEncoding];
                [NSFileHandle.fileHandleWithStandardOutput writeData:name];
            }
            return 0;
        }
        StudioLauncher *delegate=[StudioLauncher new];app.delegate=delegate;
        [app setActivationPolicy:NSApplicationActivationPolicyAccessory];
        [app run];
    }
    return 0;
}
