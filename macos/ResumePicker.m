#import <Cocoa/Cocoa.h>
#import <UniformTypeIdentifiers/UniformTypeIdentifiers.h>

typedef void (^ResumeReply)(id, NSString *);
static NSString *const ResumeUnavailable = @"Couldn’t copy this PDF. If it’s in iCloud, download it in Finder first, then choose the local file.";

// Read only the panel's selection. No path is supplied by JavaScript.
// Retain an attachment, without parsing the text or rendering the document.
static NSDictionary *ResumeAttachment(NSURL *url, NSString **failure) {
    *failure = ResumeUnavailable;
    if (!url.isFileURL || ![url.pathExtension.lowercaseString isEqual:@"pdf"]) return nil;
    [url removeAllCachedResourceValues];
    NSNumber *regular = nil, *size = nil;
    if (![url getResourceValue:&regular forKey:NSURLIsRegularFileKey error:nil] || !regular.boolValue ||
        ![url getResourceValue:&size forKey:NSURLFileSizeKey error:nil]) return nil;
    const NSUInteger limit = 10 * 1024 * 1024;
    if (!size.unsignedLongLongValue || size.unsignedLongLongValue > limit) {
        *failure = @"Choose a nonempty PDF up to 10 MB.";
        return nil;
    }
    NSData *bytes = [NSData dataWithContentsOfURL:url options:NSDataReadingUncached error:nil];
    if (!bytes || bytes.length != size.unsignedLongLongValue) return nil;
    if (bytes.length < 5 || memcmp(bytes.bytes, "%PDF-", 5)) {
        *failure = @"That file does not appear to be a PDF.";
        return nil;
    }
    *failure = nil;
    return @{@"name":url.lastPathComponent, @"size":@(bytes.length),
             @"pdf":[bytes base64EncodedStringWithOptions:0]};
}

// A file provider can stall even after the user finishes choosing a file.
// Both callbacks run on the main queue. A late read cannot replace a retry.
static void CopyResume(NSURL *url, ResumeReply reply) {
    __block ResumeReply pending = [reply copy];
    dispatch_after(dispatch_time(DISPATCH_TIME_NOW, 20 * NSEC_PER_SEC), dispatch_get_main_queue(), ^{
        if (pending) { pending(nil, ResumeUnavailable); pending = nil; }
    });
    dispatch_async(dispatch_get_global_queue(QOS_CLASS_USER_INITIATED, 0), ^{
        NSString *failure = nil;
        BOOL access = [url startAccessingSecurityScopedResource];
        NSDictionary *attachment = ResumeAttachment(url, &failure);
        if (access) [url stopAccessingSecurityScopedResource];
        dispatch_async(dispatch_get_main_queue(), ^{
            if (pending) { pending(attachment, failure); pending = nil; }
        });
    });
}

static void ChooseResume(NSWindow *window, ResumeReply reply) {
    if (window.attachedSheet) { reply(nil, @"Close the other dialog and try again."); return; }
    NSOpenPanel *panel = NSOpenPanel.openPanel;
    panel.allowedContentTypes = @[UTTypePDF];
    panel.allowsMultipleSelection = NO;
    panel.canChooseDirectories = NO;
    panel.prompt = @"Choose PDF";
    panel.message = @"Save a local copy for applications.";
    [panel beginSheetModalForWindow:window completionHandler:^(NSModalResponse result){
        if (result != NSModalResponseOK || !panel.URL) { reply(NSNull.null, nil); return; }
        CopyResume(panel.URL, reply);
    }];
}
