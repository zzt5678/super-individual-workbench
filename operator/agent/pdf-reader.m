// Isolated helper. Only stdin, stdout and a bounded page number. No path or URL arguments.
#import <Foundation/Foundation.h>
#import <PDFKit/PDFKit.h>
#import <ImageIO/ImageIO.h>
#import <CoreGraphics/CoreGraphics.h>
#include <sys/resource.h>
#include <unistd.h>

static int render(NSData *bytes, NSInteger n) {
    CGDataProviderRef dp = CGDataProviderCreateWithCFData((__bridge CFDataRef)bytes);
    CGPDFDocumentRef doc = CGPDFDocumentCreateWithProvider(dp);
    CGDataProviderRelease(dp);
    if(!doc || n < 1 || n > (NSInteger)CGPDFDocumentGetNumberOfPages(doc)) return 14;
    CGPDFPageRef page = CGPDFDocumentGetPage(doc, n);
    if(!page) return 14;
    CGRect media = CGPDFPageGetBoxRect(page,kCGPDFCropBox);
    if(CGRectIsEmpty(media)||!isfinite(media.size.width)||!isfinite(media.size.height))return 14;
    if(CGPDFPageGetRotationAngle(page)%180)media.size=CGSizeMake(media.size.height,media.size.width);
    double scale = 1740.0 / MAX(media.size.width,media.size.height);
    size_t width=llround(media.size.width*scale),height=llround(media.size.height*scale);
    if(width<1||height<1||width>1741||height>1741)return 14;
    CGRect bounds=CGRectMake(0,0,width,height);
    CGColorSpaceRef colors = CGColorSpaceCreateWithName(kCGColorSpaceSRGB);
    CGContextRef context=CGBitmapContextCreate(NULL,width,height,8,width*4,colors,(CGBitmapInfo)kCGImageAlphaNoneSkipLast);
    CGColorSpaceRelease(colors);
    if(!context)return 14;
    CGContextSetRGBFillColor(context,1,1,1,1);
    CGContextFillRect(context,bounds);
    CGContextScaleCTM(context,width/media.size.width,height/media.size.height);
    CGRect targetBox=CGRectMake(0,0,media.size.width,media.size.height);
    CGContextConcatCTM(context,CGPDFPageGetDrawingTransform(page,kCGPDFCropBox,targetBox,0,true));
    CGContextDrawPDFPage(context,page);
    CGImageRef image=CGBitmapContextCreateImage(context);
    CGContextRelease(context);
    CGPDFDocumentRelease(doc);
    if(!image)return 14;
    NSMutableData *out=[NSMutableData data];
    CGImageDestinationRef target=CGImageDestinationCreateWithData((__bridge CFMutableDataRef)out,CFSTR("public.png"),1,NULL);
    if(!target)return 14;
    CGImageDestinationAddImage(target,image,NULL);
    BOOL ok=CGImageDestinationFinalize(target);
    CFRelease(target);
    CGImageRelease(image);
    if(!ok)return 14;
    [[NSFileHandle fileHandleWithStandardOutput] writeData:out];
    return 0;
}
int main(int argc,const char *argv[]){
    @autoreleasepool {
        struct rlimit budget={18,19};
        setrlimit(RLIMIT_CPU,&budget);
        alarm(25);
        if(argc!=2)return 12;
        @try {
            NSData *input=[[NSFileHandle fileHandleWithStandardInput] readDataToEndOfFile];
            if(!input||input.length<5||input.length>32*1024*1024||memcmp(input.bytes,"%PDF-",5)!=0)return 10;
            PDFDocument *doc=[[PDFDocument alloc] initWithData:input];
            if(!doc)return 10;
            if([doc isEncrypted]||[doc isLocked]||![doc allowsCopying])return 11;
            if(!doc.pageCount||doc.pageCount>300)return 13;
            if(strcmp(argv[1],"text"))return render(input,atoi(argv[1]));
            NSMutableArray *pages=[NSMutableArray array];
            NSUInteger size=0;
            for(NSUInteger i=0;i<doc.pageCount;i++)@autoreleasepool {
                NSString *s=[doc pageAtIndex:i].string?:@"";
                size+=s.length;
                if(size>1500000)return 13;
                [pages addObject:s];
            }
            NSData *out=[NSJSONSerialization dataWithJSONObject:pages options:0 error:nil];
            if(!out)return 10;
            [[NSFileHandle fileHandleWithStandardOutput] writeData:out];
        }@catch(NSException *e){return 10;}
    }
    return 0;
}
