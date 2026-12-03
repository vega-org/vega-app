#import "VegaOrientation.h"
#import "Orientation.h"
@implementation VegaOrientation
+ (UIInterfaceOrientationMask)mask { return [Orientation getOrientation]; }
@end
