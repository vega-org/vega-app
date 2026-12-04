#import <React/RCTViewManager.h>
#import <UIKit/UIKit.h>
#import <QuartzCore/QuartzCore.h>

@interface VegaStatusFade : UIView
@end

@implementation VegaStatusFade
+ (Class)layerClass { return CAGradientLayer.class; }
@end

@interface VegaStatusMaterialView : UIView
@end

@implementation VegaStatusMaterialView {
  UIVisualEffectView *_material;
  VegaStatusFade *_fade;
}

- (instancetype)initWithFrame:(CGRect)frame {
  if ((self = [super initWithFrame:frame])) {
    self.userInteractionEnabled = NO;
    _material = [[UIVisualEffectView alloc] initWithEffect:nil];
    [self addSubview:_material];
    _fade = [[VegaStatusFade alloc] initWithFrame:CGRectZero];
    CAGradientLayer *gradient = (CAGradientLayer *)_fade.layer;
    gradient.colors = @[(id)UIColor.blackColor.CGColor,
                        (id)UIColor.blackColor.CGColor,
                        (id)UIColor.clearColor.CGColor];
    gradient.locations = @[@0, @0.52, @1];
    [self refreshMaterial];
    [NSNotificationCenter.defaultCenter addObserver:self selector:@selector(transparencyChanged:)
        name:UIAccessibilityReduceTransparencyStatusDidChangeNotification object:nil];
  }
  return self;
}

- (void)transparencyChanged:(NSNotification *)notification {
  [self refreshMaterial];
}

- (void)refreshMaterial {
  BOOL reduced = UIAccessibilityIsReduceTransparencyEnabled();
  _material.effect = reduced ? nil : [UIBlurEffect effectWithStyle:UIBlurEffectStyleSystemThinMaterialDark];
  _material.contentView.backgroundColor = reduced ? UIColor.blackColor : [UIColor colorWithWhite:1 alpha:0.035];
}

- (void)layoutSubviews {
  [super layoutSubviews];
  _material.frame = self.bounds;
  _fade.frame = _material.bounds;
  // UIKit copies a visual effect's mask. Reapply it after safe-area or rotation changes.
  _material.maskView = _fade;
}

- (void)dealloc {
  [NSNotificationCenter.defaultCenter removeObserver:self];
}
@end

@interface VegaHomeStatusMaterialManager : RCTViewManager
@end

@implementation VegaHomeStatusMaterialManager
RCT_EXPORT_MODULE(VegaHomeStatusMaterial)
- (UIView *)view {
  return [[VegaStatusMaterialView alloc] initWithFrame:CGRectZero];
}
@end
