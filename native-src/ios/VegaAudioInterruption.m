#import <AVFoundation/AVFoundation.h>
#import <React/RCTEventEmitter.h>

@interface VegaAudioInterruption : RCTEventEmitter
@end

@implementation VegaAudioInterruption

RCT_EXPORT_MODULE()

+ (BOOL)requiresMainQueueSetup
{
  return NO;
}

- (NSArray<NSString *> *)supportedEvents
{
  return @[@"VegaAudioInterruptionBegan"];
}

- (void)startObserving
{
  [[NSNotificationCenter defaultCenter] addObserver:self
                                           selector:@selector(handleInterruption:)
                                               name:AVAudioSessionInterruptionNotification
                                             object:[AVAudioSession sharedInstance]];
}

- (void)stopObserving
{
  [[NSNotificationCenter defaultCenter] removeObserver:self
                                                  name:AVAudioSessionInterruptionNotification
                                                object:[AVAudioSession sharedInstance]];
}

- (void)handleInterruption:(NSNotification *)notification
{
  NSDictionary *info = notification.userInfo;
  if ([info[AVAudioSessionInterruptionTypeKey] unsignedIntegerValue] == AVAudioSessionInterruptionTypeBegan &&
      ![info[AVAudioSessionInterruptionWasSuspendedKey] boolValue]) {
    [self sendEventWithName:@"VegaAudioInterruptionBegan" body:nil];
  }
}

@end
