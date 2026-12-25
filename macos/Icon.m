#import <AppKit/AppKit.h>

static NSColor *color(unsigned rgb) {
    return [NSColor colorWithSRGBRed:(rgb>>16)/255. green:((rgb>>8)&255)/255. blue:(rgb&255)/255. alpha:1];
}
static void box(CGFloat x, CGFloat y, CGFloat w, CGFloat h, CGFloat r, unsigned rgb) {
    [color(rgb) setFill];
    [[NSBezierPath bezierPathWithRoundedRect:NSMakeRect(x,y,w,h) xRadius:r yRadius:r] fill];
}
static void draw(void) {
    const unsigned ink=0x191A1E, gold=0xFFCF3B;
    [NSGraphicsContext saveGraphicsState];
    NSShadow *shadow=[NSShadow new]; shadow.shadowColor=[NSColor colorWithWhite:0 alpha:0.25];
    shadow.shadowOffset=NSMakeSize(0,-12);shadow.shadowBlurRadius=22;[shadow set];
    box(100,100,824,824,188,0xFAFAFA);
    [NSGraphicsContext restoreGraphicsState];
    box(100,100,824,824,188,0xDEE0E4);
    box(104,105,816,816,184,0xFFFFFF);
    box(377,633,270,150,58,ink);
    box(424,638,176,102,19,0xFFFFFF);
    box(222,240,594,432,65,ink);
    box(208,259,594,432,65,ink);
    box(240,291,530,368,36,gold);
    box(240,482,530,32,0,ink);
    box(369,352,272,292,136,ink);
    box(367,362,268,268,134,0xFFFFFF);
    NSBezierPath *tick=[NSBezierPath bezierPath];
    [tick moveToPoint:NSMakePoint(430,494)];[tick lineToPoint:NSMakePoint(481,442)];
    [tick lineToPoint:NSMakePoint(580,553)]; tick.lineWidth=39; tick.lineCapStyle=NSLineCapStyleRound;
    tick.lineJoinStyle=NSLineJoinStyleRound;[color(0x0A7954) setStroke];[tick stroke];
}
int main(int argc, const char *argv[]){
    @autoreleasepool {
        if(argc!=2)return 1;
        for(int size=16;size<=512;size*=2) for(int scale=1;scale<=2;scale++) {
            if(size==64)continue;
            const int n=size*scale;
            NSBitmapImageRep *b=[[NSBitmapImageRep alloc]initWithBitmapDataPlanes:NULL pixelsWide:n pixelsHigh:n bitsPerSample:8 samplesPerPixel:4 hasAlpha:YES isPlanar:NO colorSpaceName:NSDeviceRGBColorSpace bytesPerRow:0 bitsPerPixel:0];
            [NSGraphicsContext saveGraphicsState];
            NSGraphicsContext.currentContext=[NSGraphicsContext graphicsContextWithBitmapImageRep:b];
            CGContextScaleCTM(NSGraphicsContext.currentContext.CGContext,n/1024.,n/1024.);
            draw();
            [NSGraphicsContext restoreGraphicsState];
            NSString *name=[NSString stringWithFormat:@"%s/icon_%dx%d%@.png",argv[1],size,size,scale==2?@"@2x":@""];
            if(![[b representationUsingType:NSBitmapImageFileTypePNG properties:@{}] writeToFile:name atomically:YES])return 2;
        }
    }
    return 0;
}
