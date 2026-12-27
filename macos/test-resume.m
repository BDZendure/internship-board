#import "ResumePicker.m"
int main(void){
  @autoreleasepool {
    NSURL *dir=[NSURL fileURLWithPath:[NSTemporaryDirectory() stringByAppendingPathComponent:NSUUID.UUID.UUIDString] isDirectory:YES];
    NSFileManager *manager=NSFileManager.defaultManager;
    NSCAssert([manager createDirectoryAtURL:dir withIntermediateDirectories:NO attributes:nil error:nil],@"fixture");
    NSURL *url=[dir URLByAppendingPathComponent:@"Synthetic résumé.pdf"];
    NSString *failure=nil;
    NSCAssert(!ResumeAttachment(url,&failure)&&failure,@"missing");
    NSData *fake=[@"hello" dataUsingEncoding:NSUTF8StringEncoding];
    NSCAssert([fake writeToURL:url atomically:YES],@"prepare");
    NSCAssert(!ResumeAttachment(url,&failure)&&failure,@"wrong header");
    NSCAssert([[NSMutableData dataWithLength:10*1024*1024+1] writeToURL:url atomically:YES],@"large fixture");
    NSCAssert(!ResumeAttachment(url,&failure)&&[failure containsString:@"10 MB"],@"oversize");
    NSMutableData *sample=[NSMutableData data];
    CGDataConsumerRef consumer=CGDataConsumerCreateWithCFData((__bridge CFMutableDataRef)sample);
    CGRect size=CGRectMake(0,0,612,792);
    CGContextRef context=CGPDFContextCreate(consumer,&size,NULL);
    CGPDFContextBeginPage(context,NULL);
    CGContextFillRect(context,CGRectMake(12,12,10,10));
    CGPDFContextEndPage(context);
    CGPDFContextClose(context);
    CGContextRelease(context);
    CGDataConsumerRelease(consumer);
    NSCAssert([sample writeToURL:url atomically:YES],@"valid fixture");
    CopyResume(url, ^(id result, NSString *error) {
      NSCAssert(result&&!error,@"copy");
      NSData *saved=[[NSData alloc]initWithBase64EncodedString:result[@"pdf"] options:0];
      NSCAssert([saved isEqualToData:sample],@"bytes");
      NSCAssert([result[@"name"] isEqual:url.lastPathComponent],@"filename");
      NSCAssert([result[@"size"] unsignedIntegerValue]==sample.length,@"size");
      NSCAssert([manager removeItemAtURL:dir error:nil],@"cleanup");
      puts("PASS native asynchronous import, PDF exact bytes, Unicode filename, missing file, invalid header and size cap.");
      exit(0);
    });
  }
  dispatch_main();
}
