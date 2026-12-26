// Only the local board can call this helper. The same directory lock protects MCP writes.
#import <sys/file.h>
#import <sys/stat.h>
#import <unistd.h>
static void ScreeningFile(NSURL *directory,NSString *request,void (^reply)(id,NSString *)){
    int lock=open(directory.fileSystemRepresentation,O_RDONLY|O_DIRECTORY);
    if(lock<0||flock(lock,LOCK_EX|LOCK_NB)!=0){
        if(lock>=0)close(lock);
        reply(nil,@"Board busy");return;
    }
    @try{
        NSURL *url=[directory URLByAppendingPathComponent:@".screening.json"];
        int input=open(url.fileSystemRepresentation,O_RDONLY|O_NOFOLLOW|O_NONBLOCK);
        NSString *original=@"";
        if(input>=0){
            struct stat st;
            if(fstat(input,&st)||!S_ISREG(st.st_mode)||st.st_uid!=getuid()||(st.st_mode&077)||st.st_size>8*1024*1024){
                close(input);reply(nil,@"Expected private screening file");return;
            }
            NSFileHandle *handle=[[NSFileHandle alloc] initWithFileDescriptor:input closeOnDealloc:YES];
            NSData *contents=[handle readDataToEndOfFileAndReturnError:nil];
            [handle closeFile];
            original=contents?[[NSString alloc] initWithData:contents encoding:NSUTF8StringEncoding]:nil;
            if(!original.length){reply(nil,@"Invalid screening data");return;}
        }else if(errno!=ENOENT){reply(nil,@"Screening file inaccessible");return;}
        if(!request.length){reply(original,nil);return;}
        NSData *data=[request dataUsingEncoding:NSUTF8StringEncoding];
        NSDictionary *new=[NSJSONSerialization JSONObjectWithData:data options:0 error:nil];
        NSDictionary *old=original.length?[NSJSONSerialization JSONObjectWithData:[original dataUsingEncoding:NSUTF8StringEncoding] options:0 error:nil]:@{@"revision":@0};
        if(data.length>8*1024*1024||![old isKindOfClass:NSDictionary.class]||![new isKindOfClass:NSDictionary.class]||
           ![new[@"defaults"] isKindOfClass:NSDictionary.class]||![new[@"pending"] isKindOfClass:NSDictionary.class]||
           ![new[@"memory"] isKindOfClass:NSArray.class]||![new[@"board"] isKindOfClass:NSString.class]||
           ![new[@"revision"] isKindOfClass:NSNumber.class]||![old[@"revision"] isKindOfClass:NSNumber.class]||
           [new[@"revision"] integerValue]!=[old[@"revision"] integerValue]+1||
           (original.length&&![new[@"board"] isEqual:old[@"board"]])){
            reply(nil,@"Screening answers changed");return;
        }
        NSURL *tmp=[directory URLByAppendingPathComponent:NSUUID.UUID.UUIDString];
        int output=open(tmp.fileSystemRepresentation,O_CREAT|O_WRONLY|O_EXCL,0600);
        if(output<0){reply(nil,@"Cannot write answers");return;}
        NSFileHandle *out=[[NSFileHandle alloc] initWithFileDescriptor:output closeOnDealloc:YES];
        BOOL ok=[out writeData:data error:nil];
        ok=[out closeAndReturnError:nil]&&ok&&rename(tmp.fileSystemRepresentation,url.fileSystemRepresentation)==0;
        if(!ok)unlink(tmp.fileSystemRepresentation);
        reply(ok?request:nil,ok?nil:@"Cannot save answers");
    }@finally{close(lock);}
}
