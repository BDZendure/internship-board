// Workday can add a locale and punctuation when entering the application.
// Keep the tenant, complete job slug (including requisition) and location bound.
static NSString *WorkdayRolePath(NSURL *url) {
    if(!WorkdayOrigin(url))return nil;
    NSString *raw=[NSURLComponents componentsWithURL:url resolvingAgainstBaseURL:NO].percentEncodedPath;
    if(!raw.length||[raw rangeOfString:@"(%2f|%5c|%00|//)" options:NSRegularExpressionSearch|NSCaseInsensitiveSearch].location!=NSNotFound)return nil;
    NSMutableArray<NSString *> *parts=[[raw.stringByRemovingPercentEncoding componentsSeparatedByString:@"/"] mutableCopy];
    if(parts.count<4)return nil;
    [parts removeObjectAtIndex:0];
    if(parts.count>=4&&![parts[1] isEqual:@"job"]&&
       [parts[0] rangeOfString:@"^[a-z]{2}-[A-Z]{2}$" options:NSRegularExpressionSearch].location!=NSNotFound)[parts removeObjectAtIndex:0];
    if(parts.count<3||![parts[1] isEqual:@"job"])return nil;
    if([@[@"applyManually",@"autofillWithResume"] containsObject:parts.lastObject]){
        [parts removeLastObject];
        if(![parts.lastObject isEqual:@"apply"])return nil;
    }
    if([@[@"apply",@"application"] containsObject:parts.lastObject])[parts removeLastObject];
    if(parts.count!=3&&parts.count!=4)return nil;
    if(parts.count==4)parts[2]=[parts[2] stringByReplacingOccurrencesOfString:@"," withString:@""];
    for(NSString *part in parts)if(!part.length||[part isEqual:@"."]||[part isEqual:@".."])return nil;
    return [parts componentsJoinedByString:@"/"];
}
static BOOL SameWorkdayJob(NSURL *job,NSURL *target) {
    return WorkdayApplication(job)&&[job.host.lowercaseString isEqual:target.host.lowercaseString]&&
        [WorkdayRolePath(job) isEqual:WorkdayRolePath(target)];
}
