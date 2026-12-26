// Evaluate a data transformation in a fresh JavaScriptCore context. No ObjC
// objects, host functions, filesystem, subprocesses or network are exposed to JS.
#import <Foundation/Foundation.h>
#import <JavaScriptCore/JavaScriptCore.h>
#include <sys/resource.h>
#include <mach/mach.h>
#include <unistd.h>

int main(void) {
 @autoreleasepool {
    struct rlimit cpu = {3, 4};
    if (setrlimit(RLIMIT_CPU, &cpu) != 0) return 20;
    dispatch_source_t guard = dispatch_source_create(DISPATCH_SOURCE_TYPE_TIMER, 0, 0, dispatch_get_global_queue(QOS_CLASS_USER_INITIATED,0));
    dispatch_source_set_timer(guard, DISPATCH_TIME_NOW, 25*NSEC_PER_MSEC, 2*NSEC_PER_MSEC);
    dispatch_source_set_event_handler(guard, ^{
      task_vm_info_data_t usage;
      mach_msg_type_number_t size = TASK_VM_INFO_COUNT;
      if (task_info(mach_task_self(), TASK_VM_INFO, (task_info_t)&usage, &size) != KERN_SUCCESS ||
          usage.phys_footprint > 384ULL*1024*1024) _exit(7);
    });
    dispatch_resume(guard);
    NSData *input = [NSFileHandle.fileHandleWithStandardInput readDataToEndOfFile];
    if (!input.length || input.length > 16*1024*1024) return 2;
    NSDictionary *req = [NSJSONSerialization JSONObjectWithData:input options:0 error:NULL];
    if (![req isKindOfClass:NSDictionary.class] || ![req[@"code"] isKindOfClass:NSString.class] ||
        ![req[@"data"] isKindOfClass:NSDictionary.class]) return 2;
    JSContext *js = [JSContext new];
    if (!js) return 2;
    NSData *data = [NSJSONSerialization dataWithJSONObject:req[@"data"] options:0 error:NULL];
    NSString *json = [[NSString alloc] initWithData:data encoding:NSUTF8StringEncoding];
    NSString *src = [NSString stringWithFormat:@"'use strict';const data=JSON.parse(payload);delete globalThis.payload;const encode=JSON.stringify;encode((function(data){\n%@\n})(data))",req[@"code"]];
    js[@"payload"] = json;
    JSValue *out = [js evaluateScript:src];
    if (js.exception || !out.isString) {
      NSString *reason = [js.exception[@"name"] toString];
      if ([reason isEqualToString:@"SyntaxError"]) return 3;
      if ([reason isEqualToString:@"ReferenceError"]) return 4;
      if ([reason isEqualToString:@"TypeError"]) return 5;
      return 6;
    }
    NSData *encoded = [out.toString dataUsingEncoding:NSUTF8StringEncoding];
    if (encoded.length > 512*1024) return 7;
    [NSFileHandle.fileHandleWithStandardOutput writeData:encoded];
    dispatch_source_cancel(guard);
 }
 return 0;
}
