#import <PDFKit/PDFKit.h>

// PDF bytes come from the user's selected document, never from a page-supplied path.
static NSString *ResumeText(NSString *base64) {
    if(![base64 isKindOfClass:NSString.class] || base64.length>13981016)return nil;
    NSData *bytes=[[NSData alloc] initWithBase64EncodedString:base64 options:0];
    if(bytes.length<5 || bytes.length>10485760 || memcmp(bytes.bytes,"%PDF-",5)!=0)return nil;
    @try {
        PDFDocument *pdf=[[PDFDocument alloc] initWithData:bytes];
        if(!pdf || pdf.isLocked || !pdf.allowsCopying || pdf.pageCount>15)return nil;
        NSMutableString *text=[NSMutableString string];
        NSMutableOrderedSet *links=[NSMutableOrderedSet orderedSet];
        for(NSUInteger i=0;i<pdf.pageCount;i++){
            PDFPage *page=[pdf pageAtIndex:i];
            NSString *line=page.string;
            if(line.length)[text appendFormat:@"%@\n",line];
            if(text.length>80000)return nil;
            for(PDFAnnotation *a in page.annotations){
                NSURL *u=a.URL;
                if(!u || ![@[@"http",@"https"] containsObject:u.scheme.lowercaseString])continue;
                if(![@[@"linkedin.com",@"www.linkedin.com",@"github.com",@"www.github.com"] containsObject:u.host.lowercaseString])continue;
                if(u.path.length>1 && u.path.length<200)[links addObject:[NSString stringWithFormat:@"https://%@%@",u.host,u.path]];
            }
        }
        if(!text.length)return nil;
        for(NSString *url in links)[text appendFormat:@"\n%@",url];
        return text;
    } @catch(NSException *exception) {
        return nil;
    }
}
