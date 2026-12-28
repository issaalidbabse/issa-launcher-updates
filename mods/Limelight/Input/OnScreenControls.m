//
//  OnScreenControls.m
//  Moonlight
//
//  Created by Diego Waxemberg on 12/28/14.
//  Copyright (c) 2014 Moonlight Stream. All rights reserved.
//

#import "OnScreenControls.h"
#import "StreamView.h"
#import "ControllerSupport.h"
#import "Controller.h"
#import <CoreMotion/CoreMotion.h>
#include "Limelight.h"

#define UPDATE_BUTTON(x, y) (buttonFlags = \
(y) ? (buttonFlags | (x)) : (buttonFlags & ~(x)))

@implementation OnScreenControls {
    CALayer* _aButton;
    CALayer* _bButton;
    CALayer* _xButton;
    CALayer* _yButton;
    CALayer* _upButton;
    CALayer* _downButton;
    CALayer* _leftButton;
    CALayer* _rightButton;
    CALayer* _leftStickBackground;
    CALayer* _leftStick;
    CALayer* _rightStickBackground;
    CALayer* _rightStick;
    CALayer* _startButton;
    CALayer* _selectButton;
    CALayer* _r1Button;
    CALayer* _r2Button;
    CALayer* _r3Button;
    CALayer* _l1Button;
    CALayer* _l2Button;
    CALayer* _l3Button;
    
    UITouch* _aTouch;
    UITouch* _bTouch;
    UITouch* _xTouch;
    UITouch* _yTouch;
    UITouch* _dpadTouch;
    UITouch* _lsTouch;
    UITouch* _rsTouch;
    UITouch* _startTouch;
    UITouch* _selectTouch;
    UITouch* _r1Touch;
    UITouch* _r2Touch;
    UITouch* _r3Touch;
    UITouch* _l1Touch;
    UITouch* _l2Touch;
    UITouch* _l3Touch;
    
    NSDate* l3TouchStart;
    NSDate* r3TouchStart;
    
    BOOL l3Set;
    BOOL r3Set;
    
    BOOL _largeScreen;
    CGRect _controlArea;
    CGSize _layoutSize;
    NSArray<NSValue*>* _divisionFrames;
    UIView* _view;
    OnScreenControlsLevel _level;
    BOOL _visible;
    
    ControllerSupport *_controllerSupport;
    Controller *_controller;
    // IssaLink layout editor state
    BOOL _issaEditMode;
    NSMutableDictionary* _issaLayout;
    CALayer* _issaEditLayer;
    NSString* _issaEditName;
    CGPoint _issaEditTouchStart;
    CGPoint _issaEditOffsetStart;
    CGFloat _issaPinchStartDist;
    CGFloat _issaPinchStartScale;
    NSMutableSet* _issaEditTouches;
    // IssaLink steering wheel
    CALayer* _wheelLayer;
    UITouch* _wheelTouch;
    CGFloat _wheelAngle;
    CGFloat _wheelLastTouchAngle;
    CGPoint _wheelBaseCenter;
    NSMutableArray* _deadTouches;
    BOOL _swapABXY;
    // IssaLink v3: car mode, sensitivity
    CALayer* _toggleLayer; CALayer* _gasLayer; CALayer* _brakeLayer;
    CALayer* _handLayer; CALayer* _shootLayer; CALayer* _keyboardLayer;
    CALayer* _radioLayer; CALayer* _weaponLayer; CALayer* _exitLayer;
    CALayer* _cameraLayer; CALayer* _gyroLayer;
    CALayer* _gasFill; CALayer* _brakeFill;
    UITouch* _gasTouch; UITouch* _brakeTouch; UITouch* _handTouch; UITouch* _shootTouch;
    UITouch* _radioTouch; UITouch* _weaponTouch; UITouch* _exitTouch;
    UITouch* _cameraTouch; CGPoint _cameraStart; CMMotionManager* _motion; BOOL _gyroOn; NSDate* _weaponDownAt; NSTimer* _radioTimer;
    BOOL _carMode;
    UIView* _issaPanel; UISlider* _stickSlider; UISlider* _rsSlider; UISlider* _gyroSlider;
}

static const float EDGE_WIDTH = .05;

//static const float BUTTON_SIZE = 50;
static const float BUTTON_DIST = 20;
static float BUTTON_CENTER_X;
static float BUTTON_CENTER_Y;

static const float D_PAD_DIST = 10;
static float D_PAD_CENTER_X;
static float D_PAD_CENTER_Y;

static const float DEAD_ZONE_PADDING = 15;

static const double STICK_CLICK_RATE = 100;
static const float STICK_DEAD_ZONE = .1;
static float STICK_INNER_SIZE;
static float STICK_OUTER_SIZE;
static float LS_CENTER_X;
static float LS_CENTER_Y;
static float RS_CENTER_X;
static float RS_CENTER_Y;

static float START_X;
static float START_Y;

static float SELECT_X;
static float SELECT_Y;

static float R1_X;
static float R1_Y;
static float R2_X;
static float R2_Y;
static float R3_X;
static float R3_Y;
static float L1_X;
static float L1_Y;
static float L2_X;
static float L2_Y;
static float L3_X;
static float L3_Y;

- (id) initWithView:(UIView*)view controllerSup:(ControllerSupport*)controllerSupport streamConfig:(StreamConfiguration*)streamConfig {
    self = [self init];
    _view = view;
    _controllerSupport = controllerSupport;
    _controller = [controllerSupport getOscController];
    _deadTouches = [[NSMutableArray alloc] init];
    _swapABXY = streamConfig.swapABXYButtons;

    [self updateControlArea];

    _aButton = [CALayer layer];
    _bButton = [CALayer layer];
    _xButton = [CALayer layer];
    _yButton = [CALayer layer];
    _upButton = [CALayer layer];
    _downButton = [CALayer layer];
    _leftButton = [CALayer layer];
    _rightButton = [CALayer layer];
    _l1Button = [CALayer layer];
    _r1Button = [CALayer layer];
    _l2Button = [CALayer layer];
    _r2Button = [CALayer layer];
    _l3Button = [CALayer layer];
    _r3Button = [CALayer layer];
    _startButton = [CALayer layer];
    _selectButton = [CALayer layer];
    _leftStickBackground = [CALayer layer];
    _rightStickBackground = [CALayer layer];
    _leftStick = [CALayer layer];
    _rightStick = [CALayer layer];
    _wheelLayer = [CALayer layer];
    _toggleLayer = [CALayer layer]; _gasLayer = [CALayer layer]; _brakeLayer = [CALayer layer];
    _handLayer = [CALayer layer]; _shootLayer = [CALayer layer]; _keyboardLayer = [CALayer layer];
    _radioLayer = [CALayer layer]; _weaponLayer = [CALayer layer]; _exitLayer = [CALayer layer];
    _cameraLayer = [CALayer layer]; _gyroLayer = [CALayer layer];
    _gasFill = [CALayer layer]; _brakeFill = [CALayer layer];
    _gasFill.backgroundColor = [UIColor colorWithRed:0.1 green:0.9 blue:0.2 alpha:0.75].CGColor;
    _brakeFill.backgroundColor = [UIColor colorWithRed:0.95 green:0.15 blue:0.15 alpha:0.75].CGColor;
    [_gasLayer addSublayer:_gasFill]; [_brakeLayer addSublayer:_brakeFill];
    _gyroOn = [[NSUserDefaults standardUserDefaults] boolForKey:@"IssaGyroOn"];
    _carMode = [[NSUserDefaults standardUserDefaults] boolForKey:@"IssaCarMode"];
    
    return self;
}

- (BOOL) isLargeScreen {
    // Use the large screen layout on iPads and on other displays that are regular-sized
    // in both dimensions, like the inner display of iPhone Duo. The phone layout would
    // put the controls far from the user's thumbs and close to the fold on those displays.
    return [UIDevice currentDevice].userInterfaceIdiom == UIUserInterfaceIdiomPad ||
        (_view.traitCollection.horizontalSizeClass == UIUserInterfaceSizeClassRegular &&
         _view.traitCollection.verticalSizeClass == UIUserInterfaceSizeClassRegular);
}

- (void) updateControlArea {
    _largeScreen = [self isLargeScreen];
    _controlArea = CGRectMake(0, 0, _view.bounds.size.width, _view.bounds.size.height);
    if (_largeScreen)
    {
        // Cut down the control area on large screens so the controls are more reachable
        _controlArea.size.height = _view.bounds.size.height / 2.0;
        _controlArea.origin.y = _view.bounds.size.height - _controlArea.size.height;
    }
    else
    {
        _controlArea.origin.x = _controlArea.size.width * EDGE_WIDTH;
        _controlArea.size.width -= _controlArea.origin.x * 2;
    }

    for (NSValue* value in _divisionFrames) {
        CGRect regionFrame = value.CGRectValue;
        if (regionFrame.size.width >= regionFrame.size.height) {
            // Horizontal fold (e.g. tabletop / clamshell posture): keep controls on the lower half
            CGFloat lowerTop = CGRectGetMaxY(regionFrame);
            CGFloat lowerHeight = _view.bounds.size.height - lowerTop;
            if (lowerHeight >= 160.0) {
                _controlArea.origin.y = lowerTop;
                _controlArea.size.height = lowerHeight;
                break;
            }
        }
    }
}

// Returns the frames of the active division regions of our view, like the
// fold of iPhone Duo's inner display. Divisions are only active while partially folded.
- (NSArray<NSValue*>*) getDivisionFrames {
    NSMutableArray<NSValue*>* frames = [[NSMutableArray alloc] init];
#if !TARGET_OS_TV
    if (@available(iOS 27.1, *)) {
        for (UIViewReservedRegion* region in [_view reservedRegionsOfKind:[UIViewReservedRegionKind divisionRegionKind]]) {
            if (!CGRectIsEmpty(region.frame)) {
                [frames addObject:[NSValue valueWithCGRect:region.frame]];
            }
        }
    }
#endif
    return frames;
}

// This must be called from our view's layoutSubviews. UIKit lays the view out again
// when the reserved regions read during layout change, so this also gets called when
// the device is folded or unfolded without the size of the view changing.
- (void) updateLayout {
    NSArray<NSValue*>* divisionFrames = [self getDivisionFrames];
    if (CGSizeEqualToSize(_view.bounds.size, _layoutSize) &&
        [divisionFrames isEqualToArray:_divisionFrames] &&
        [self isLargeScreen] == _largeScreen) {
        return;
    }
    _layoutSize = _view.bounds.size;
    _divisionFrames = divisionFrames;

    [self updateControlArea];

    // Only update controls if we're showing, otherwise
    // show will do it for us.
    if (_visible) {
        // Move the controls immediately rather than animating them, since
        // touches are hit tested against their on-screen positions
        [CATransaction begin];
        [CATransaction setDisableActions:YES];
        [self updateControls];

        // Redrawing the sticks centers them, so put any held stick back
        // under the user's finger
        NSMutableSet* stickTouches = [[NSMutableSet alloc] init];
        if (_lsTouch != nil) {
            [stickTouches addObject:_lsTouch];
        }
        if (_rsTouch != nil) {
            [stickTouches addObject:_rsTouch];
        }
        if (stickTouches.count > 0) {
            [self handleTouchMovedEvent:stickTouches];
        }
        [CATransaction commit];
    }
}

// Returns an X coordinate for a control of the given width that keeps it off of
// the division regions found during our last layout.
- (float) xAvoidingDivisions:(float)x width:(float)width {
    for (NSValue* value in _divisionFrames) {
        CGRect regionFrame = value.CGRectValue;
        if (regionFrame.size.height <= regionFrame.size.width) {
            continue;
        }
        if (x + width / 2 > CGRectGetMinX(regionFrame) && x - width / 2 < CGRectGetMaxX(regionFrame)) {
            // Move the control to whichever side of the division its center is on
            if (x < CGRectGetMidX(regionFrame)) {
                x = CGRectGetMinX(regionFrame) - width / 2;
            }
            else {
                x = CGRectGetMaxX(regionFrame) + width / 2;
            }
        }
    }
    return x;
}

- (void) avoidDivisionRegions {
    float dpadWidth = (D_PAD_DIST + [UIImage imageNamed:@"LeftButton"].size.width) * 2;
    float buttonsWidth = (BUTTON_DIST + [UIImage imageNamed:@"XButton"].size.width) * 2;
    float stickWidth = [UIImage imageNamed:@"StickOuter"].size.width;

    D_PAD_CENTER_X = [self xAvoidingDivisions:D_PAD_CENTER_X width:dpadWidth];
    BUTTON_CENTER_X = [self xAvoidingDivisions:BUTTON_CENTER_X width:buttonsWidth];
    LS_CENTER_X = [self xAvoidingDivisions:LS_CENTER_X width:stickWidth];
    RS_CENTER_X = [self xAvoidingDivisions:RS_CENTER_X width:stickWidth];
    START_X = [self xAvoidingDivisions:START_X width:[UIImage imageNamed:@"StartButton"].size.width];
    SELECT_X = [self xAvoidingDivisions:SELECT_X width:[UIImage imageNamed:@"SelectButton"].size.width];
    L1_X = [self xAvoidingDivisions:L1_X width:[UIImage imageNamed:@"L1"].size.width];
    R1_X = [self xAvoidingDivisions:R1_X width:[UIImage imageNamed:@"R1"].size.width];
    L2_X = [self xAvoidingDivisions:L2_X width:[UIImage imageNamed:@"L2"].size.width];
    R2_X = [self xAvoidingDivisions:R2_X width:[UIImage imageNamed:@"R2"].size.width];
    L3_X = [self xAvoidingDivisions:L3_X width:[UIImage imageNamed:@"L3"].size.width];
    R3_X = [self xAvoidingDivisions:R3_X width:[UIImage imageNamed:@"R3"].size.width];
}

- (void) show {
    _visible = YES;
        
    [self updateControls];
}

- (void) setLevel:(OnScreenControlsLevel)level {
    _level = level;
    
    // Only update controls if we're showing, otherwise
    // show will do it for us.
    if (_visible) {
        [self updateControls];
    }
}

- (OnScreenControlsLevel) getLevel {
    return _level;
}

- (void) updateControls {
    switch (_level) {
        case OnScreenControlsLevelOff:
            [_wheelLayer removeFromSuperlayer];
            [self hideIssaControls];
            [self hideButtons];
            [self hideBumpers];
            [self hideTriggers];
            [self hideStartSelect];
            [self hideSticks];
            [self hideL3R3];
            break;
        case OnScreenControlsLevelAutoGCGamepad:
            // GCGamepad is missing triggers, both analog sticks,
            // and the select button
            [self setupGamepadControls];
            [self avoidDivisionRegions];

            [self hideButtons];
            [self hideBumpers];
            [self hideL3R3];
            [self drawTriggers];
            [self drawStartSelect];
            [self drawSticks];
            break;
        case OnScreenControlsLevelAutoGCExtendedGamepad:
            // GCExtendedGamepad is missing R3, L3, and select
            [self setupExtendedGamepadControls];
            [self avoidDivisionRegions];

            [self hideButtons];
            [self hideBumpers];
            [self hideTriggers];
            [self drawStartSelect];
            [self hideSticks];
            [self drawL3R3];
            break;
        case OnScreenControlsLevelAutoGCExtendedGamepadWithStickButtons:
            // This variant of GCExtendedGamepad has L3 and R3 but
            // is still missing Select
            [self setupExtendedGamepadControls];
            [self avoidDivisionRegions];

            [self hideButtons];
            [self hideBumpers];
            [self hideTriggers];
            [self hideL3R3];
            [self drawStartSelect];
            [self hideSticks];
            break;
        case OnScreenControlsLevelSimple:
            [self setupSimpleControls];
            [self avoidDivisionRegions];

            [self hideTriggers];
            [self hideL3R3];
            [self hideBumpers];
            [self hideSticks];
            [self drawStartSelect];
            [self drawButtons];
            if (_carMode || _issaEditMode) { [self drawWheel]; } else { [_wheelLayer removeFromSuperlayer]; }
            [self drawIssaControls];
            break;
        case OnScreenControlsLevelFull:
            [self setupComplexControls];
            [self avoidDivisionRegions];

            [self drawButtons];
            [self drawStartSelect];
            [self drawBumpers];
            [self drawTriggers];
            [self drawSticks];
            if (_carMode || _issaEditMode) { [self drawWheel]; } else { [_wheelLayer removeFromSuperlayer]; }
            [self drawIssaControls];
            [self hideL3R3]; // Full controls don't need these they have the sticks
            break;
        default:
            Log(LOG_W, @"Unknown on-screen controls level: %d", (int)_level);
            break;
    }
    [self applyIssaControlScale];
}

// IssaLink modification: bigger buttons, and a layout editor.
// Triple-tap anywhere to enter/exit edit mode. In edit mode:
//   drag a button to move it, pinch it to resize,
//   double-tap it to hide/show it. Layout is saved automatically.
- (NSDictionary<NSString*, CALayer*>*) issaNamedLayers {
    return @{
        @"A": _aButton, @"B": _bButton, @"X": _xButton, @"Y": _yButton,
        @"Up": _upButton, @"Down": _downButton, @"Left": _leftButton, @"Right": _rightButton,
        @"L1": _l1Button, @"R1": _r1Button, @"L2": _l2Button, @"R2": _r2Button,
        @"L3": _l3Button, @"R3": _r3Button,
        @"Start": _startButton, @"Select": _selectButton,
        @"Wheel": _wheelLayer,
        @"Toggle": _toggleLayer, @"Gas": _gasLayer, @"Brake": _brakeLayer,
        @"Handbrake": _handLayer, @"Shoot": _shootLayer, @"Keyboard": _keyboardLayer,
        @"Radio": _radioLayer, @"Weapon": _weaponLayer, @"ExitCar": _exitLayer,
        @"Camera": _cameraLayer, @"Gyro": _gyroLayer,
        @"LeftStick": _leftStickBackground, @"RightStick": _rightStickBackground
    };
}

- (NSMutableDictionary*) issaLayout {
    if (_issaLayout == nil) {
        NSDictionary* saved = [[NSUserDefaults standardUserDefaults] dictionaryForKey:@"IssaLinkLayout"];
        _issaLayout = saved ? [saved mutableCopy] : [[NSMutableDictionary alloc] init];
    }
    return _issaLayout;
}

- (NSMutableDictionary*) issaEntryForName:(NSString*)name {
    NSMutableDictionary* layout = [self issaLayout];
    NSMutableDictionary* entry = [layout[name] mutableCopy];
    if (entry == nil) {
        entry = [@{@"dx": @0, @"dy": @0, @"scale": @1.0, @"hidden": @NO} mutableCopy];
    }
    layout[name] = entry;
    return entry;
}

- (void) issaSaveLayout {
    [[NSUserDefaults standardUserDefaults] setObject:[self issaLayout] forKey:@"IssaLinkLayout"];
    [[NSUserDefaults standardUserDefaults] synchronize];
}

- (CGPoint) issaStickCenter:(BOOL)left {
    NSDictionary* e = [self issaLayout][left ? @"LeftStick" : @"RightStick"];
    CGFloat dx = e ? [e[@"dx"] floatValue] : 0;
    CGFloat dy = e ? [e[@"dy"] floatValue] : 0;
    return left ? CGPointMake(LS_CENTER_X + dx, LS_CENTER_Y + dy)
                : CGPointMake(RS_CENTER_X + dx, RS_CENTER_Y + dy);
}
- (void) issaApplyWheelTransform {
    NSDictionary* entry = [self issaLayout][@"Wheel"];
    CGFloat us = entry ? [entry[@"scale"] floatValue] : 1.0;
    if (us < 0.5) us = 0.5; if (us > 2.5) us = 2.5;
    CGFloat total = 1.35 * us;
    _wheelLayer.transform = CATransform3DConcat(
        CATransform3DMakeRotation(_wheelAngle, 0, 0, 1),
        CATransform3DMakeScale(total, total, 1.0));
}
- (void) issaSetEditMode:(BOOL)edit {
    _issaEditMode = edit;
    [self issaShowPanel:edit];
    if (!edit) [self issaSaveLayout];
    [self updateControls];
}
- (BOOL) issaCarMode { return _carMode; }
- (void) issaSetCarMode:(BOOL)car {
    _carMode = car;
    [[NSUserDefaults standardUserDefaults] setBool:car forKey:@"IssaCarMode"];
    _wheelAngle = 0;
    [self updateControls];
}
- (void) applyIssaControlScale {
    const CGFloat issaScale = 1.35;
    NSDictionary<NSString*, CALayer*>* named = [self issaNamedLayers];
    for (NSString* name in named) {
        CALayer* layer = named[name];
        NSDictionary* entry = [self issaLayout][name];
        CGFloat userScale = entry ? [entry[@"scale"] floatValue] : 1.0;
        if (userScale < 0.5) userScale = 0.5;
        if (userScale > 2.5) userScale = 2.5;
        CGFloat total = issaScale * userScale;
        if (layer == _wheelLayer) {
            layer.transform = CATransform3DConcat(
                CATransform3DMakeRotation(_wheelAngle, 0, 0, 1),
                CATransform3DMakeScale(total, total, 1.0));
        } else {
            layer.transform = CATransform3DMakeScale(total, total, 1.0);
        }
        if (entry) {
            CGPoint pos = (layer == _wheelLayer) ? _wheelBaseCenter : layer.position;
            pos.x += [entry[@"dx"] floatValue];
            pos.y += [entry[@"dy"] floatValue];
            layer.position = pos;
        }
        BOOL hidden = entry && [entry[@"hidden"] boolValue];
        layer.hidden = hidden && !_issaEditMode;
        layer.opacity = hidden ? 0.25 : 0.9;
        layer.borderWidth = _issaEditMode ? 2.0 : 0.0;
        layer.borderColor = [UIColor cyanColor].CGColor;
        layer.cornerRadius = layer.bounds.size.width / 2;
    }
    // Sticks: user scale/offset/hide from layout editor (bg + inner together)
    struct { CALayer* bg; CALayer* inner; NSString* name; } sticks[2] = {
        {_leftStickBackground, _leftStick, @"LeftStick"},
        {_rightStickBackground, _rightStick, @"RightStick"}};
    for (int i = 0; i < 2; i++) {
        NSDictionary* e = [self issaLayout][sticks[i].name];
        CGFloat us = e ? [e[@"scale"] floatValue] : 1.0;
        if (us < 0.5) us = 0.5; if (us > 2.5) us = 2.5;
        CGFloat dx = e ? [e[@"dx"] floatValue] : 0;
        CGFloat dy = e ? [e[@"dy"] floatValue] : 0;
        BOOL hid = e && [e[@"hidden"] boolValue];
        for (CALayer* layer in @[sticks[i].bg, sticks[i].inner]) {
            // inner stick frame is moved by touches; only transform/opacity here,
            // offset applied to bg position and via effective centers in touch math
            layer.transform = CATransform3DMakeScale(issaScale * us, issaScale * us, 1.0);
            layer.opacity = hid ? 0.25 : 0.9;
            layer.hidden = hid && !_issaEditMode;
            layer.borderWidth = _issaEditMode ? 2.0 : 0.0;
            layer.borderColor = [UIColor cyanColor].CGColor;
            layer.cornerRadius = layer.bounds.size.width / 2;
        }
        if (sticks[i].bg.superlayer != nil) {
            CGPoint c = (i == 0) ? CGPointMake(LS_CENTER_X, LS_CENTER_Y)
                                 : CGPointMake(RS_CENTER_X, RS_CENTER_Y);
            sticks[i].bg.position = CGPointMake(c.x + dx, c.y + dy);
            if ((i == 0 && _lsTouch == nil) || (i == 1 && _rsTouch == nil)) {
                sticks[i].inner.position = CGPointMake(c.x + dx, c.y + dy);
            }
        }
    }
    {
        if (_carMode) {
            // Car mode: hide ALL foot controls
            for (CALayer* layer in @[_aButton,_bButton,_xButton,_yButton,
                 _upButton,_downButton,_leftButton,_rightButton,
                 _l1Button,_r1Button,_l2Button,_r2Button,_l3Button,_r3Button,
                 _startButton,_selectButton,
                 _leftStickBackground,_leftStick,_rightStickBackground,_rightStick])
                layer.hidden = YES;
        } else {
            // Foot mode: hide car controls
            _wheelLayer.hidden = YES;
            for (CALayer* layer in @[_gasLayer,_brakeLayer,_handLayer,_shootLayer,_radioLayer,_weaponLayer,_exitLayer])
                layer.hidden = YES;
        }
    }
}

- (NSString*) issaLayerNameAtPoint:(CGPoint)point {
    NSDictionary<NSString*, CALayer*>* named = [self issaNamedLayers];
    for (NSString* name in named) {
        CALayer* layer = named[name];
        if (layer.superlayer != nil && [layer.presentationLayer hitTest:point]) {
            return name;
        }
    }
    return nil;
}

- (UIImage*) issaWheelImage {
    CGFloat size = 170;
    UIGraphicsBeginImageContextWithOptions(CGSizeMake(size, size), NO, 0);
    CGContextRef ctx = UIGraphicsGetCurrentContext();
    CGFloat c = size / 2;
    // Outer rim
    CGContextSetStrokeColorWithColor(ctx, [UIColor colorWithWhite:0.15 alpha:0.95].CGColor);
    CGContextSetLineWidth(ctx, 16);
    CGContextStrokeEllipseInRect(ctx, CGRectMake(10, 10, size - 20, size - 20));
    CGContextSetStrokeColorWithColor(ctx, [UIColor colorWithRed:0.2 green:0.55 blue:1.0 alpha:0.95].CGColor);
    CGContextSetLineWidth(ctx, 4);
    CGContextStrokeEllipseInRect(ctx, CGRectMake(19, 19, size - 38, size - 38));
    // Spokes: left, right, bottom
    CGContextSetStrokeColorWithColor(ctx, [UIColor colorWithWhite:0.25 alpha:0.95].CGColor);
    CGContextSetLineWidth(ctx, 13);
    CGContextMoveToPoint(ctx, c, c);
    CGContextAddLineToPoint(ctx, 14, c);
    CGContextMoveToPoint(ctx, c, c);
    CGContextAddLineToPoint(ctx, size - 14, c);
    CGContextMoveToPoint(ctx, c, c);
    CGContextAddLineToPoint(ctx, c, size - 14);
    CGContextStrokePath(ctx);
    // Top marker so rotation is visible
    CGContextSetFillColorWithColor(ctx, [UIColor redColor].CGColor);
    CGContextFillEllipseInRect(ctx, CGRectMake(c - 7, 4, 14, 14));
    // Hub
    CGContextSetFillColorWithColor(ctx, [UIColor colorWithWhite:0.3 alpha:0.98].CGColor);
    CGContextFillEllipseInRect(ctx, CGRectMake(c - 24, c - 24, 48, 48));
    CGContextSetFillColorWithColor(ctx, [UIColor whiteColor].CGColor);
    CGContextFillEllipseInRect(ctx, CGRectMake(c - 8, c - 8, 16, 16));
    UIImage* image = UIGraphicsGetImageFromCurrentImageContext();
    UIGraphicsEndImageContext();
    return image;
}

- (void) drawWheel {
    UIImage* image = [self issaWheelImage];
    CGFloat size = 150;
    CGFloat cx = _controlArea.origin.x + _controlArea.size.width * 0.17;
    CGFloat cy = _controlArea.origin.y + _controlArea.size.height * 0.76;
    _wheelBaseCenter = CGPointMake(cx, cy);
    _wheelLayer.frame = CGRectMake(cx - size / 2, cy - size / 2, size, size);
    _wheelLayer.contents = (id)image.CGImage;
    [_view.layer addSublayer:_wheelLayer];
}

- (CGFloat) issaAngleOfPoint:(CGPoint)point aroundCenter:(CGPoint)center {
    return atan2(point.y - center.y, point.x - center.x);
}

- (void) issaUpdateWheelSteering {
    const CGFloat maxAngle = 3.14159; // 180 each way = 360 total
    CGFloat value = _wheelAngle / maxAngle;
    if (value > 1) value = 1;
    if (value < -1) value = -1;
    [_controllerSupport updateLeftStick:_controller x:0x7FFE * value y:0];
    [_controllerSupport updateFinished:_controller];
}


// ===== IssaLink v2 =====
- (UIImage*) issaLabelImage:(NSString*)text w:(CGFloat)w h:(CGFloat)h color:(UIColor*)color {
    UIGraphicsBeginImageContextWithOptions(CGSizeMake(w, h), NO, 0);
    CGContextRef ctx = UIGraphicsGetCurrentContext();
    CGRect r = CGRectMake(2, 2, w - 4, h - 4);
    CGContextSetFillColorWithColor(ctx, [UIColor colorWithRed:0.02 green:0.08 blue:0.22 alpha:0.82].CGColor);
    CGContextSetStrokeColorWithColor(ctx, color.CGColor);
    CGContextSetLineWidth(ctx, 3);
    UIBezierPath* path = [UIBezierPath bezierPathWithRoundedRect:r cornerRadius:16];
    [path fill]; [path stroke];
    NSDictionary* attrs = @{NSFontAttributeName: [UIFont boldSystemFontOfSize:20],
                            NSForegroundColorAttributeName: [UIColor whiteColor]};
    CGSize ts = [text sizeWithAttributes:attrs];
    [text drawAtPoint:CGPointMake((w - ts.width) / 2, (h - ts.height) / 2) withAttributes:attrs];
    UIImage* img = UIGraphicsGetImageFromCurrentImageContext();
    UIGraphicsEndImageContext();
    return img;
}
- (void) issaPlace:(CALayer*)layer img:(UIImage*)img cx:(CGFloat)cx cy:(CGFloat)cy {
    layer.frame = CGRectMake(cx - img.size.width / 2, cy - img.size.height / 2,
                             img.size.width, img.size.height);
    layer.contents = (id)img.CGImage;
    [_view.layer addSublayer:layer];
}
- (void) drawIssaControls {
    CGFloat W = _controlArea.size.width, H = _controlArea.size.height;
    CGFloat ox = _controlArea.origin.x, oy = _controlArea.origin.y;
    UIColor* neon = [UIColor colorWithRed:0.15 green:0.6 blue:1.0 alpha:1.0];
    [self issaPlace:_toggleLayer
                img:[self issaLabelImage:(_carMode ? @"🚗 سيارة" : @"🚶 رجل") w:110 h:52 color:neon]
                 cx:ox + W * 0.5 cy:oy + H * 0.10];
    [self issaPlace:_keyboardLayer
                img:[self issaLabelImage:@"⌨️" w:76 h:52 color:neon]
                 cx:ox + W * 0.5 cy:oy + H * 0.22];
    [self issaPlace:_gasLayer img:[self issaLabelImage:@"بنزين" w:92 h:130 color:[UIColor greenColor]]
                 cx:ox + W * 0.93 cy:oy + H * 0.78];
    [self issaPlace:_brakeLayer img:[self issaLabelImage:@"فرامل" w:92 h:110 color:[UIColor redColor]]
                 cx:ox + W * 0.80 cy:oy + H * 0.82];
    [self issaPlace:_handLayer img:[self issaLabelImage:@"هاندبريك" w:110 h:56 color:[UIColor orangeColor]]
                 cx:ox + W * 0.86 cy:oy + H * 0.55];
    [self issaPlace:_shootLayer img:[self issaLabelImage:@"🔫 طخ" w:96 h:64 color:[UIColor yellowColor]]
                 cx:ox + W * 0.70 cy:oy + H * 0.55];
    [self issaPlace:_radioLayer img:[self issaLabelImage:@"📻 راديو" w:110 h:56 color:[UIColor cyanColor]]
                 cx:ox + W * 0.38 cy:oy + H * 0.38];
    [self issaPlace:_weaponLayer img:[self issaLabelImage:@"🔫 سلاح" w:110 h:56 color:[UIColor magentaColor]]
                 cx:ox + W * 0.62 cy:oy + H * 0.38];
    [self issaPlace:_exitLayer img:[self issaLabelImage:@"🚪 انزل" w:110 h:56 color:[UIColor orangeColor]]
                 cx:ox + W * 0.50 cy:oy + H * 0.52];
    [self issaPlace:_cameraLayer img:[self issaLabelImage:@"📷 كاميرا" w:110 h:56 color:[UIColor whiteColor]]
                 cx:ox + W * 0.50 cy:oy + H * 0.66];
    [self issaPlace:_gyroLayer img:[self issaLabelImage:(_gyroOn ? @"Gyro ✓" : @"Gyro") w:96 h:52 color:(_gyroOn ? [UIColor greenColor] : neon)]
                 cx:ox + W * 0.66 cy:oy + H * 0.22];
}
- (void) hideIssaControls {
    for (CALayer* l in @[_toggleLayer, _gasLayer, _brakeLayer, _handLayer, _shootLayer, _keyboardLayer, _radioLayer, _weaponLayer, _exitLayer, _cameraLayer, _gyroLayer])
        [l removeFromSuperlayer];
}
- (float) issaStickSens {
    float v = [[NSUserDefaults standardUserDefaults] floatForKey:@"IssaStickSens"];
    return v > 0 ? v : 1.4f;
}
- (float) issaSmoothStick:(float)v {
    if (fabsf(v) < 0.04f) return 0;
    float out = copysignf(powf(fabsf(v), 0.85f), v) * [self issaStickSens];
    if (out > 1) out = 1; if (out < -1) out = -1;
    return out;
}
- (float) issaRsSens { float v=[[NSUserDefaults standardUserDefaults] floatForKey:@"IssaRsSens"]; return v>0?v:1.8f; }
- (float) issaGyroSens { float v=[[NSUserDefaults standardUserDefaults] floatForKey:@"IssaGyroSens"]; return v>0?v:3.2f; }
- (void) issaGyroApply:(BOOL)on {
    _gyroOn = on;
    [[NSUserDefaults standardUserDefaults] setBool:on forKey:@"IssaGyroOn"];
    if (on) {
        if (_motion == nil) _motion = [[CMMotionManager alloc] init];
        _motion.deviceMotionUpdateInterval = 1.0/60.0;
        __weak __typeof__(self) weakSelf = self;
        [_motion startDeviceMotionUpdatesToQueue:[NSOperationQueue mainQueue]
            withHandler:^(CMDeviceMotion* motion, NSError* error) {
            __strong __typeof__(weakSelf) self = weakSelf;
            if (!self || !self->_gyroOn || self->_issaEditMode || self->_cameraTouch || self->_rsTouch) return;
            CMRotationRate rr = motion.rotationRate;
            float k = [self issaGyroSens] * 0.55f;
            // Landscape: device x ~ world up (yaw), device y ~ sideways (pitch)
            float sx = -rr.x * k;
            float sy = -rr.y * k;
            if (fabsf(sx) < 0.03f) sx = 0;
            if (fabsf(sy) < 0.03f) sy = 0;
            if (sx > 1) sx = 1; if (sx < -1) sx = -1;
            if (sy > 1) sy = 1; if (sy < -1) sy = -1;
            [self->_controllerSupport updateRightStick:self->_controller x:0x7FFE*sx y:0x7FFE*sy];
            [self->_controllerSupport updateFinished:self->_controller];
        }];
    } else {
        [_motion stopDeviceMotionUpdates];
        [_controllerSupport updateRightStick:_controller x:0 y:0];
        [_controllerSupport updateFinished:_controller];
    }
    [self updateControls];
}
- (void) issaShowPanel:(BOOL)show {
    if (!show) { [_issaPanel removeFromSuperview]; _issaPanel = nil; return; }
    if (_issaPanel != nil) return;
    CGFloat w = MIN(_view.bounds.size.width - 40, 420);
    _issaPanel = [[UIView alloc] initWithFrame:CGRectMake(
        (_view.bounds.size.width - w) / 2, 60, w, 170)];
    _issaPanel.backgroundColor = [UIColor colorWithRed:0.02 green:0.08 blue:0.22 alpha:0.92];
    _issaPanel.layer.cornerRadius = 14;
    _issaPanel.layer.borderColor = [UIColor cyanColor].CGColor;
    _issaPanel.layer.borderWidth = 2;
    UILabel* l2 = [[UILabel alloc] initWithFrame:CGRectMake(12, 6, w - 24, 22)];
    l2.text = @"حساسية العصاية الشمال (مشي)"; l2.textColor = [UIColor whiteColor];
    l2.font = [UIFont boldSystemFontOfSize:15]; l2.textAlignment = NSTextAlignmentCenter;
    _stickSlider = [[UISlider alloc] initWithFrame:CGRectMake(16, 30, w - 32, 28)];
    _stickSlider.minimumValue = 0.5; _stickSlider.maximumValue = 2.5;
    _stickSlider.value = [self issaStickSens];
    [_stickSlider addTarget:self action:@selector(issaStickSliderChanged:)
           forControlEvents:UIControlEventValueChanged];
    [_issaPanel addSubview:l2]; [_issaPanel addSubview:_stickSlider];
    UILabel* l3 = [[UILabel alloc] initWithFrame:CGRectMake(12, 58, w - 24, 22)];
    l3.text = @"حساسية عصاية الكاميرا (يمين)"; l3.textColor = [UIColor whiteColor];
    l3.font = [UIFont boldSystemFontOfSize:15]; l3.textAlignment = NSTextAlignmentCenter;
    _rsSlider = [[UISlider alloc] initWithFrame:CGRectMake(16, 82, w - 32, 28)];
    _rsSlider.minimumValue = 0.5; _rsSlider.maximumValue = 3.0; _rsSlider.value = [self issaRsSens];
    [_rsSlider addTarget:self action:@selector(issaRsSliderChanged:) forControlEvents:UIControlEventValueChanged];
    UILabel* l4 = [[UILabel alloc] initWithFrame:CGRectMake(12, 112, w - 24, 22)];
    l4.text = @"حساسية الجيروسكوب (كاميرا)"; l4.textColor = [UIColor whiteColor];
    l4.font = [UIFont boldSystemFontOfSize:15]; l4.textAlignment = NSTextAlignmentCenter;
    _gyroSlider = [[UISlider alloc] initWithFrame:CGRectMake(16, 136, w - 32, 28)];
    _gyroSlider.minimumValue = 0.5; _gyroSlider.maximumValue = 4.0; _gyroSlider.value = [self issaGyroSens];
    [_gyroSlider addTarget:self action:@selector(issaGyroSliderChanged:) forControlEvents:UIControlEventValueChanged];
    [_issaPanel addSubview:l3]; [_issaPanel addSubview:_rsSlider];
    [_issaPanel addSubview:l4]; [_issaPanel addSubview:_gyroSlider];
    [_view addSubview:_issaPanel];
}
- (void) issaStickSliderChanged:(UISlider*)sender {
    [[NSUserDefaults standardUserDefaults] setFloat:sender.value forKey:@"IssaStickSens"];
}
- (void) issaRsSliderChanged:(UISlider*)sender {
    [[NSUserDefaults standardUserDefaults] setFloat:sender.value forKey:@"IssaRsSens"];
}
- (void) issaGyroSliderChanged:(UISlider*)sender {
    [[NSUserDefaults standardUserDefaults] setFloat:sender.value forKey:@"IssaGyroSens"];
}

- (BOOL) issaHandleEditTouchDown:(NSSet*)touches {
    if (!_issaEditMode) {
        return NO;
    }
    if (_issaEditTouches == nil) {
        _issaEditTouches = [[NSMutableSet alloc] init];
    }
    [_issaEditTouches unionSet:touches];
    UITouch* touch = [touches anyObject];
    CGPoint point = [touch locationInView:_view];
    NSString* name = [self issaLayerNameAtPoint:point];
    if (name != nil) {
        _issaEditName = name;
        _issaEditLayer = [self issaNamedLayers][name];
        _issaEditTouchStart = point;
        NSMutableDictionary* entry = [self issaEntryForName:name];
        _issaEditOffsetStart = CGPointMake([entry[@"dx"] floatValue], [entry[@"dy"] floatValue]);
        if (touch.tapCount == 2) {
            entry[@"hidden"] = @(![entry[@"hidden"] boolValue]);
            [self issaSaveLayout];
            [self updateControls];
        }
    }
    if (_issaEditTouches.count == 2 && _issaEditName != nil) {
        NSArray* two = [_issaEditTouches allObjects];
        CGPoint p1 = [two[0] locationInView:_view];
        CGPoint p2 = [two[1] locationInView:_view];
        _issaPinchStartDist = hypot(p1.x - p2.x, p1.y - p2.y);
        _issaPinchStartScale = [[self issaEntryForName:_issaEditName][@"scale"] floatValue];
        if (_issaPinchStartScale <= 0) _issaPinchStartScale = 1.0;
    }
    return YES;
}

- (BOOL) issaHandleEditTouchMoved:(NSSet*)touches {
    if (!_issaEditMode || _issaEditName == nil) {
        return _issaEditMode;
    }
    NSMutableDictionary* entry = [self issaEntryForName:_issaEditName];
    if (_issaEditTouches.count == 2 && _issaPinchStartDist > 0) {
        NSArray* two = [_issaEditTouches allObjects];
        CGPoint p1 = [two[0] locationInView:_view];
        CGPoint p2 = [two[1] locationInView:_view];
        CGFloat dist = hypot(p1.x - p2.x, p1.y - p2.y);
        CGFloat scale = _issaPinchStartScale * dist / _issaPinchStartDist;
        if (scale < 0.5) scale = 0.5;
        if (scale > 2.5) scale = 2.5;
        entry[@"scale"] = @(scale);
    } else {
        UITouch* touch = [touches anyObject];
        CGPoint point = [touch locationInView:_view];
        entry[@"dx"] = @(_issaEditOffsetStart.x + point.x - _issaEditTouchStart.x);
        entry[@"dy"] = @(_issaEditOffsetStart.y + point.y - _issaEditTouchStart.y);
    }
    [CATransaction begin];
    [CATransaction setDisableActions:YES];
    [self updateControls];
    [CATransaction commit];
    return YES;
}

- (BOOL) issaHandleEditTouchUp:(NSSet*)touches {
    if (!_issaEditMode) {
        return NO;
    }
    [_issaEditTouches minusSet:touches];
    if (_issaEditTouches.count == 0) {
        _issaEditLayer = nil;
        _issaEditName = nil;
        _issaPinchStartDist = 0;
        [self issaSaveLayout];
    }
    return YES;
}

// For GCExtendedGamepad controls we move start, select, L3, and R3 to the button
- (void) setupExtendedGamepadControls {
    // Start with the default complex layout
    [self setupComplexControls];
    
    START_X = _controlArea.size.width * .95 + _controlArea.origin.x;
    START_Y = _controlArea.size.height * .9 + _controlArea.origin.y;
    SELECT_X = _controlArea.size.width * .05 + _controlArea.origin.x;
    SELECT_Y = _controlArea.size.height * .9 + _controlArea.origin.y;
    
    L3_Y = _controlArea.size.height * .85 + _controlArea.origin.y;
    R3_Y = _controlArea.size.height * .85 + _controlArea.origin.y;
    
    if (_largeScreen) {
        L3_X = _controlArea.size.width * .15 + _controlArea.origin.x;
        R3_X = _controlArea.size.width * .85 + _controlArea.origin.x;
    }
    else {
        L3_X = _controlArea.size.width * .25 + _controlArea.origin.x;
        R3_X = _controlArea.size.width * .75 + _controlArea.origin.x;
    }
}

// For GCGamepad controls we move triggers, start, and select
// to sit right above the analog sticks
- (void) setupGamepadControls {
    // Start with the default complex layout
    [self setupComplexControls];
    
    L2_Y = _controlArea.size.height * .75 + _controlArea.origin.y;
    L2_X = _controlArea.size.width * .05 + _controlArea.origin.x;
    
    R2_Y = _controlArea.size.height * .75 + _controlArea.origin.y;
    R2_X = _controlArea.size.width * .95 + _controlArea.origin.x;
    
    START_X = _controlArea.size.width * .95 + _controlArea.origin.x;
    START_Y = _controlArea.size.height * .95 + _controlArea.origin.y;
    SELECT_X = _controlArea.size.width * .05 + _controlArea.origin.x;
    SELECT_Y = _controlArea.size.height * .95 + _controlArea.origin.y;
    
    if (_largeScreen) {
        // The analog sticks are kept closer to the sides on large screens
        LS_CENTER_X = _controlArea.size.width * .15 + _controlArea.origin.x;
        RS_CENTER_X = _controlArea.size.width * .85 + _controlArea.origin.x;
    }
}

// For simple controls we move the triggers and buttons to the bottom
- (void) setupSimpleControls {
    // Start with the default complex layout
    [self setupComplexControls];
    
    START_Y = _controlArea.size.height * .9 + _controlArea.origin.y;
    SELECT_Y = _controlArea.size.height * .9 + _controlArea.origin.y;
    
    L2_Y = _controlArea.size.height * .9 + _controlArea.origin.y;
    L2_X = _controlArea.size.width * .1 + _controlArea.origin.x;

    R2_Y = _controlArea.size.height * .9 + _controlArea.origin.y;
    R2_X = _controlArea.size.width * .9 + _controlArea.origin.x;
    
    if (_largeScreen) {
        // Lower the D-pad and buttons on large screens
        D_PAD_CENTER_Y = _controlArea.size.height * .75 + _controlArea.origin.y;
        BUTTON_CENTER_Y = _controlArea.size.height * .75 + _controlArea.origin.y;
        
        // Move Start and Select closer to sides
        SELECT_X = _controlArea.size.width * .2 + _controlArea.origin.x;
        START_X = _controlArea.size.width * .8 + _controlArea.origin.x;
    }
    else {
        SELECT_X = _controlArea.size.width * .4 + _controlArea.origin.x;
        START_X = _controlArea.size.width * .6 + _controlArea.origin.x;
    }
}

- (void) setupComplexControls
{
    D_PAD_CENTER_X = _controlArea.size.width * .1 + _controlArea.origin.x;
    D_PAD_CENTER_Y = _controlArea.size.height * .60 + _controlArea.origin.y;
    BUTTON_CENTER_X = _controlArea.size.width * .9 + _controlArea.origin.x;
    BUTTON_CENTER_Y = _controlArea.size.height * .60 + _controlArea.origin.y;
    
    if (_largeScreen)
    {
        // The analog sticks are kept closer to the sides on large screens
        LS_CENTER_X = _controlArea.size.width * .22 + _controlArea.origin.x;
        LS_CENTER_Y = _controlArea.size.height * .80 + _controlArea.origin.y;
        RS_CENTER_X = _controlArea.size.width * .77 + _controlArea.origin.x;
        RS_CENTER_Y = _controlArea.size.height * .80 + _controlArea.origin.y;
    }
    else
    {
        LS_CENTER_X = _controlArea.size.width * .35 + _controlArea.origin.x;
        LS_CENTER_Y = _controlArea.size.height * .75 + _controlArea.origin.y;
        RS_CENTER_X = _controlArea.size.width * .65 + _controlArea.origin.x;
        RS_CENTER_Y = _controlArea.size.height * .75 + _controlArea.origin.y;
    }
    
    START_X = _controlArea.size.width * .9 + _controlArea.origin.x;
    START_Y = _controlArea.size.height * .9 + _controlArea.origin.y;
    SELECT_X = _controlArea.size.width * .1 + _controlArea.origin.x;
    SELECT_Y = _controlArea.size.height * .9 + _controlArea.origin.y;
    
    L1_Y = _controlArea.size.height * .27 + _controlArea.origin.y;
    L2_Y = _controlArea.size.height * .1 + _controlArea.origin.y;
    R1_Y = _controlArea.size.height * .27 + _controlArea.origin.y;
    R2_Y = _controlArea.size.height * .1 + _controlArea.origin.y;
    
    if (_largeScreen) {
        // Move L/R buttons closer to the side on large screens
        L1_X = _controlArea.size.width * .05 + _controlArea.origin.x;
        L2_X = _controlArea.size.width * .05 + _controlArea.origin.x;
        R1_X = _controlArea.size.width * .95 + _controlArea.origin.x;
        R2_X = _controlArea.size.width * .95 + _controlArea.origin.x;
    }
    else {
        L1_X = _controlArea.size.width * .1 + _controlArea.origin.x;
        L2_X = _controlArea.size.width * .1 + _controlArea.origin.x;
        R1_X = _controlArea.size.width * .9 + _controlArea.origin.x;
        R2_X = _controlArea.size.width * .9 + _controlArea.origin.x;
    }
}

- (void) drawButtons {
    UIImage* aButtonImage = [UIImage imageNamed:@"AButton"];
    UIImage* bButtonImage = [UIImage imageNamed:@"BButton"];
    UIImage* xButtonImage = [UIImage imageNamed:@"XButton"];
    UIImage* yButtonImage = [UIImage imageNamed:@"YButton"];
    
    CGRect aButtonFrame = CGRectMake(BUTTON_CENTER_X - aButtonImage.size.width / 2, BUTTON_CENTER_Y + BUTTON_DIST, aButtonImage.size.width, aButtonImage.size.height);
    CGRect bButtonFrame = CGRectMake(BUTTON_CENTER_X + BUTTON_DIST, BUTTON_CENTER_Y - bButtonImage.size.height / 2, bButtonImage.size.width, bButtonImage.size.height);
    CGRect xButtonFrame = CGRectMake(BUTTON_CENTER_X - BUTTON_DIST - xButtonImage.size.width, BUTTON_CENTER_Y - xButtonImage.size.height/ 2, xButtonImage.size.width, xButtonImage.size.height);
    CGRect yButtonFrame = CGRectMake(BUTTON_CENTER_X - yButtonImage.size.width / 2, BUTTON_CENTER_Y - BUTTON_DIST - yButtonImage.size.height, yButtonImage.size.width, yButtonImage.size.height);
    
    // create A button
    _aButton.contents = (id) aButtonImage.CGImage;
    _aButton.frame = _swapABXY ? bButtonFrame : aButtonFrame;
    [_view.layer addSublayer:_aButton];
    
    // create B button
    _bButton.frame = _swapABXY ? aButtonFrame : bButtonFrame;
    _bButton.contents = (id) bButtonImage.CGImage;
    [_view.layer addSublayer:_bButton];
    
    // create X Button
    _xButton.frame = _swapABXY ? yButtonFrame : xButtonFrame;
    _xButton.contents = (id) xButtonImage.CGImage;
    [_view.layer addSublayer:_xButton];
    
    // create Y Button
    _yButton.frame = _swapABXY ? xButtonFrame : yButtonFrame;
    _yButton.contents = (id) yButtonImage.CGImage;
    [_view.layer addSublayer:_yButton];
    
    // create Down button
    UIImage* downButtonImage = [UIImage imageNamed:@"DownButton"];
    _downButton.frame = CGRectMake(D_PAD_CENTER_X - downButtonImage.size.width / 2, D_PAD_CENTER_Y + D_PAD_DIST, downButtonImage.size.width, downButtonImage.size.height);
    _downButton.contents = (id) downButtonImage.CGImage;
    [_view.layer addSublayer:_downButton];
    
    // create Right button
    UIImage* rightButtonImage = [UIImage imageNamed:@"RightButton"];
    _rightButton.frame = CGRectMake(D_PAD_CENTER_X + D_PAD_DIST, D_PAD_CENTER_Y - rightButtonImage.size.height / 2, rightButtonImage.size.width, rightButtonImage.size.height);
    _rightButton.contents = (id) rightButtonImage.CGImage;
    [_view.layer addSublayer:_rightButton];
    
    // create Up button
    UIImage* upButtonImage = [UIImage imageNamed:@"UpButton"];
    _upButton.frame = CGRectMake(D_PAD_CENTER_X - upButtonImage.size.width / 2, D_PAD_CENTER_Y - D_PAD_DIST - upButtonImage.size.height, upButtonImage.size.width, upButtonImage.size.height);
    _upButton.contents = (id) upButtonImage.CGImage;
    [_view.layer addSublayer:_upButton];
    
    // create Left button
    UIImage* leftButtonImage = [UIImage imageNamed:@"LeftButton"];
    _leftButton.frame = CGRectMake(D_PAD_CENTER_X - D_PAD_DIST - leftButtonImage.size.width, D_PAD_CENTER_Y - leftButtonImage.size.height / 2, leftButtonImage.size.width, leftButtonImage.size.height);
    _leftButton.contents = (id) leftButtonImage.CGImage;
    [_view.layer addSublayer:_leftButton];
}

- (void) drawStartSelect {
    // create Start button
    UIImage* startButtonImage = [UIImage imageNamed:@"StartButton"];
    _startButton.frame = CGRectMake(START_X - startButtonImage.size.width / 2, START_Y - startButtonImage.size.height / 2, startButtonImage.size.width, startButtonImage.size.height);
    _startButton.contents = (id) startButtonImage.CGImage;
    [_view.layer addSublayer:_startButton];
    
    // create Select button
    UIImage* selectButtonImage = [UIImage imageNamed:@"SelectButton"];
    _selectButton.frame = CGRectMake(SELECT_X - selectButtonImage.size.width / 2, SELECT_Y - selectButtonImage.size.height / 2, selectButtonImage.size.width, selectButtonImage.size.height);
    _selectButton.contents = (id) selectButtonImage.CGImage;
    [_view.layer addSublayer:_selectButton];
}

- (void) drawBumpers {
    // create L1 button
    UIImage* l1ButtonImage = [UIImage imageNamed:@"L1"];
    _l1Button.frame = CGRectMake(L1_X - l1ButtonImage.size.width / 2, L1_Y - l1ButtonImage.size.height / 2, l1ButtonImage.size.width, l1ButtonImage.size.height);
    _l1Button.contents = (id) l1ButtonImage.CGImage;
    [_view.layer addSublayer:_l1Button];
    
    // create R1 button
    UIImage* r1ButtonImage = [UIImage imageNamed:@"R1"];
    _r1Button.frame = CGRectMake(R1_X - r1ButtonImage.size.width / 2, R1_Y - r1ButtonImage.size.height / 2, r1ButtonImage.size.width, r1ButtonImage.size.height);
    _r1Button.contents = (id) r1ButtonImage.CGImage;
    [_view.layer addSublayer:_r1Button];
}

- (void) drawTriggers {
    // create L2 button
    UIImage* l2ButtonImage = [UIImage imageNamed:@"L2"];
    _l2Button.frame = CGRectMake(L2_X - l2ButtonImage.size.width / 2, L2_Y - l2ButtonImage.size.height / 2, l2ButtonImage.size.width, l2ButtonImage.size.height);
    _l2Button.contents = (id) l2ButtonImage.CGImage;
    [_view.layer addSublayer:_l2Button];
    
    // create R2 button
    UIImage* r2ButtonImage = [UIImage imageNamed:@"R2"];
    _r2Button.frame = CGRectMake(R2_X - r2ButtonImage.size.width / 2, R2_Y - r2ButtonImage.size.height / 2, r2ButtonImage.size.width, r2ButtonImage.size.height);
    _r2Button.contents = (id) r2ButtonImage.CGImage;
    [_view.layer addSublayer:_r2Button];
}

- (void) drawSticks {
    // create left analog stick
    UIImage* leftStickBgImage = [UIImage imageNamed:@"StickOuter"];
    _leftStickBackground.frame = CGRectMake(LS_CENTER_X - leftStickBgImage.size.width / 2, LS_CENTER_Y - leftStickBgImage.size.height / 2, leftStickBgImage.size.width, leftStickBgImage.size.height);
    _leftStickBackground.contents = (id) leftStickBgImage.CGImage;
    [_view.layer addSublayer:_leftStickBackground];
    
    UIImage* leftStickImage = [UIImage imageNamed:@"StickInner"];
    _leftStick.frame = CGRectMake(LS_CENTER_X - leftStickImage.size.width / 2, LS_CENTER_Y - leftStickImage.size.height / 2, leftStickImage.size.width, leftStickImage.size.height);
    _leftStick.contents = (id) leftStickImage.CGImage;
    [_view.layer addSublayer:_leftStick];
    
    // create right analog stick
    UIImage* rightStickBgImage = [UIImage imageNamed:@"StickOuter"];
    _rightStickBackground.frame = CGRectMake(RS_CENTER_X - rightStickBgImage.size.width / 2, RS_CENTER_Y - rightStickBgImage.size.height / 2, rightStickBgImage.size.width, rightStickBgImage.size.height);
    _rightStickBackground.contents = (id) rightStickBgImage.CGImage;
    [_view.layer addSublayer:_rightStickBackground];
    
    UIImage* rightStickImage = [UIImage imageNamed:@"StickInner"];
    _rightStick.frame = CGRectMake(RS_CENTER_X - rightStickImage.size.width / 2, RS_CENTER_Y - rightStickImage.size.height / 2, rightStickImage.size.width, rightStickImage.size.height);
    _rightStick.contents = (id) rightStickImage.CGImage;
    [_view.layer addSublayer:_rightStick];
    
    STICK_INNER_SIZE = rightStickImage.size.width;
    STICK_OUTER_SIZE = rightStickBgImage.size.width;
}

- (void) drawL3R3 {
    UIImage* l3ButtonImage = [UIImage imageNamed:@"L3"];
    _l3Button.frame = CGRectMake(L3_X - l3ButtonImage.size.width / 2, L3_Y - l3ButtonImage.size.height / 2, l3ButtonImage.size.width, l3ButtonImage.size.height);
    _l3Button.contents = (id) l3ButtonImage.CGImage;
    _l3Button.cornerRadius = l3ButtonImage.size.width / 2;
    _l3Button.borderColor = [UIColor colorWithRed:15.f/255 green:160.f/255 blue:40.f/255 alpha:1.f].CGColor;
    [_view.layer addSublayer:_l3Button];
    
    UIImage* r3ButtonImage = [UIImage imageNamed:@"R3"];
    _r3Button.frame = CGRectMake(R3_X - r3ButtonImage.size.width / 2, R3_Y - r3ButtonImage.size.height / 2, r3ButtonImage.size.width, r3ButtonImage.size.height);
    _r3Button.contents = (id) r3ButtonImage.CGImage;
    _r3Button.cornerRadius = r3ButtonImage.size.width / 2;
    _r3Button.borderColor = [UIColor colorWithRed:15.f/255 green:160.f/255 blue:40.f/255 alpha:1.f].CGColor;
    [_view.layer addSublayer:_r3Button];
}

- (void) hideButtons {
    [_aButton removeFromSuperlayer];
    [_bButton removeFromSuperlayer];
    [_xButton removeFromSuperlayer];
    [_yButton removeFromSuperlayer];
    [_upButton removeFromSuperlayer];
    [_downButton removeFromSuperlayer];
    [_leftButton removeFromSuperlayer];
    [_rightButton removeFromSuperlayer];
}

- (void) hideStartSelect {
    [_startButton removeFromSuperlayer];
    [_selectButton removeFromSuperlayer];
}

- (void) hideBumpers {
    [_l1Button removeFromSuperlayer];
    [_r1Button removeFromSuperlayer];
}

- (void) hideTriggers {
    [_l2Button removeFromSuperlayer];
    [_r2Button removeFromSuperlayer];
}

- (void) hideSticks {
    [_leftStickBackground removeFromSuperlayer];
    [_rightStickBackground removeFromSuperlayer];
    [_leftStick removeFromSuperlayer];
    [_rightStick removeFromSuperlayer];
}

- (void) hideL3R3 {
    [_l3Button removeFromSuperlayer];
    [_r3Button removeFromSuperlayer];
}

- (BOOL) handleTouchMovedEvent:touches {
    if ([self issaHandleEditTouchMoved:touches]) {
        return YES;
    }
    if (_wheelTouch != nil && [touches containsObject:_wheelTouch]) {
        CGPoint point = [_wheelTouch locationInView:_view];
        CGFloat angle = [self issaAngleOfPoint:point aroundCenter:_wheelLayer.position];
        CGFloat delta = angle - _wheelLastTouchAngle;
        while (delta > M_PI) delta -= 2 * M_PI;
        while (delta < -M_PI) delta += 2 * M_PI;
        _wheelLastTouchAngle = angle;
        _wheelAngle += delta;
        const CGFloat maxAngle = 3.14159; // 180 each way = 360 total
        if (_wheelAngle > maxAngle) _wheelAngle = maxAngle;
        if (_wheelAngle < -maxAngle) _wheelAngle = -maxAngle;
        [CATransaction begin];
        [CATransaction setDisableActions:YES];
        [self issaApplyWheelTransform];
        [CATransaction commit];
        [self issaUpdateWheelSteering];
        return YES;
    }
    BOOL pedalMoved = NO;
    if (_gasTouch != nil && [touches containsObject:_gasTouch]) {
        float gv=[self issaPedalValue:_gasLayer point:[_gasTouch locationInView:_view]];
        [_controllerSupport updateRightTrigger:_controller right:(uint8_t)(0xFF*gv)];
        [self issaPedalFill:_gasFill pedal:_gasLayer value:gv]; pedalMoved = YES;
    }
    if (_brakeTouch != nil && [touches containsObject:_brakeTouch]) {
        float bv=[self issaPedalValue:_brakeLayer point:[_brakeTouch locationInView:_view]];
        [_controllerSupport updateLeftTrigger:_controller left:(uint8_t)(0xFF*bv)];
        [self issaPedalFill:_brakeFill pedal:_brakeLayer value:bv]; pedalMoved = YES;
    }
    if (pedalMoved) { [_controllerSupport updateFinished:_controller]; }
    if (_cameraTouch != nil && [touches containsObject:_cameraTouch]) {
        CGPoint point = [_cameraTouch locationInView:_view];
        float sx = (point.x - _cameraStart.x) / 70.0f;
        float sy = -(point.y - _cameraStart.y) / 70.0f;
        sx = copysignf(powf(fminf(fabsf(sx),1.0f), 0.85f), sx);
        sy = copysignf(powf(fminf(fabsf(sy),1.0f), 0.85f), sy);
        [_controllerSupport updateRightStick:_controller x:0x7FFE*sx y:0x7FFE*sy];
        [_controllerSupport updateFinished:_controller];
        return YES;
    }
    BOOL updated = false;
    BOOL buttonTouch = false;
    CGPoint lsC = [self issaStickCenter:YES];
    CGPoint rsC = [self issaStickCenter:NO];
    float rsMaxX = rsC.x + STICK_OUTER_SIZE / 2;
    float rsMaxY = rsC.y + STICK_OUTER_SIZE / 2;
    float rsMinX = rsC.x - STICK_OUTER_SIZE / 2;
    float rsMinY = rsC.y - STICK_OUTER_SIZE / 2;
    float lsMaxX = lsC.x + STICK_OUTER_SIZE / 2;
    float lsMaxY = lsC.y + STICK_OUTER_SIZE / 2;
    float lsMinX = lsC.x - STICK_OUTER_SIZE / 2;
    float lsMinY = lsC.y - STICK_OUTER_SIZE / 2;
    
    for (UITouch* touch in touches) {
        CGPoint touchLocation = [touch locationInView:_view];
        float xLoc = touchLocation.x;
        float yLoc = touchLocation.y;
        if (touch == _lsTouch) {
            if (xLoc > lsMaxX) xLoc = lsMaxX;
            if (xLoc < lsMinX) xLoc = lsMinX;
            if (yLoc > lsMaxY) yLoc = lsMaxY;
            if (yLoc < lsMinY) yLoc = lsMinY;
            
            _leftStick.frame = CGRectMake(xLoc - STICK_INNER_SIZE / 2, yLoc - STICK_INNER_SIZE / 2, STICK_INNER_SIZE, STICK_INNER_SIZE);
            
            float xStickVal = (xLoc - lsC.x) / (lsMaxX - lsC.x);
            float yStickVal = (yLoc - lsC.y) / (lsMaxY - lsC.y);
            xStickVal = [self issaSmoothStick:xStickVal];
            yStickVal = [self issaSmoothStick:yStickVal];
            
            [_controllerSupport updateLeftStick:_controller x:0x7FFE * xStickVal y:0x7FFE * -yStickVal];
            
            updated = true;
        } else if (touch == _rsTouch) {
            if (xLoc > rsMaxX) xLoc = rsMaxX;
            if (xLoc < rsMinX) xLoc = rsMinX;
            if (yLoc > rsMaxY) yLoc = rsMaxY;
            if (yLoc < rsMinY) yLoc = rsMinY;
            
            _rightStick.frame = CGRectMake(xLoc - STICK_INNER_SIZE / 2, yLoc - STICK_INNER_SIZE / 2, STICK_INNER_SIZE, STICK_INNER_SIZE);
            
            float xStickVal = (xLoc - rsC.x) / (rsMaxX - rsC.x);
            float yStickVal = (yLoc - rsC.y) / (rsMaxY - rsC.y);
            
            xStickVal = fabsf(xStickVal) < 0.04f ? 0 : copysignf(powf(fabsf(xStickVal), 0.8f), xStickVal) * [self issaRsSens];
            yStickVal = fabsf(yStickVal) < 0.04f ? 0 : copysignf(powf(fabsf(yStickVal), 0.8f), yStickVal) * [self issaRsSens];
            if (xStickVal > 1) xStickVal = 1; if (xStickVal < -1) xStickVal = -1;
            if (yStickVal > 1) yStickVal = 1; if (yStickVal < -1) yStickVal = -1;
            
            [_controllerSupport updateRightStick:_controller x:0x7FFE * xStickVal y:0x7FFE * -yStickVal];
            
            updated = true;
        } else if (touch == _dpadTouch) {
            [_controllerSupport clearButtonFlag:_controller
                                          flags:UP_FLAG | DOWN_FLAG | LEFT_FLAG | RIGHT_FLAG];
            
            // Allow the user to slide their finger to another d-pad button
            if ([_upButton.presentationLayer hitTest:touchLocation]) {
                [_controllerSupport setButtonFlag:_controller flags:UP_FLAG];
                updated = true;
            } else if ([_downButton.presentationLayer hitTest:touchLocation]) {
                [_controllerSupport setButtonFlag:_controller flags:DOWN_FLAG];
                updated = true;
            } else if ([_leftButton.presentationLayer hitTest:touchLocation]) {
                [_controllerSupport setButtonFlag:_controller flags:LEFT_FLAG];
                updated = true;
            } else if ([_rightButton.presentationLayer hitTest:touchLocation]) {
                [_controllerSupport setButtonFlag:_controller flags:RIGHT_FLAG];
                updated = true;
            }
            
            buttonTouch = true;
        } else if (touch == _aTouch) {
            buttonTouch = true;
        } else if (touch == _bTouch) {
            buttonTouch = true;
        } else if (touch == _xTouch) {
            buttonTouch = true;
        } else if (touch == _yTouch) {
            buttonTouch = true;
        } else if (touch == _startTouch) {
            buttonTouch = true;
        } else if (touch == _selectTouch) {
            buttonTouch = true;
        } else if (touch == _l1Touch) {
            buttonTouch = true;
        } else if (touch == _r1Touch) {
            buttonTouch = true;
        } else if (touch == _l2Touch) {
            buttonTouch = true;
        } else if (touch == _r2Touch) {
            buttonTouch = true;
        } else if (touch == _l3Touch) {
            buttonTouch = true;
        } else if (touch == _r3Touch) {
            buttonTouch = true;
        }
        if ([_deadTouches containsObject:touch]) {
            updated = true;
        }
    }
    if (updated) {
        [_controllerSupport updateFinished:_controller];
    }
    return updated || buttonTouch;
}

- (float) issaPedalValue:(CALayer*)layer point:(CGPoint)point {
    CGRect f = layer.presentationLayer ? layer.presentationLayer.frame : layer.frame;
    if (f.size.height <= 0) return 1.0f;
    float v = (CGRectGetMaxY(f) - point.y) / f.size.height;
    // bottom = light, top = full; keep a minimum so any press moves
    v = 0.15f + 0.85f * v;
    if (v < 0.1f) v = 0.1f; if (v > 1.0f) v = 1.0f;
    return v;
}
- (void) issaPedalFill:(CALayer*)fill pedal:(CALayer*)pedal value:(float)v {
    CGFloat w = pedal.bounds.size.width, h = pedal.bounds.size.height;
    [CATransaction begin]; [CATransaction setDisableActions:YES];
    fill.frame = CGRectMake(4, h - 4 - (h - 8) * v, w - 8, (h - 8) * v);
    fill.cornerRadius = 10;
    [CATransaction commit];
}
- (void) issaRadioPulse:(NSTimer*)timer {
    if (_radioTouch == nil) { [timer invalidate]; return; }
    [_controllerSupport clearButtonFlag:_controller flags:LEFT_FLAG];
    [_controllerSupport updateFinished:_controller];
    dispatch_after(dispatch_time(DISPATCH_TIME_NOW, (int64_t)(0.07 * NSEC_PER_SEC)), dispatch_get_main_queue(), ^{
        if (self->_radioTouch != nil) {
            [self->_controllerSupport setButtonFlag:self->_controller flags:LEFT_FLAG];
            [self->_controllerSupport updateFinished:self->_controller];
        }
    });
}
- (BOOL)handleTouchDownEvent:touches {
    if ([self issaHandleEditTouchDown:touches]) {
        return YES;
    }
    for (UITouch* touch in touches) {
        CGPoint point = [touch locationInView:_view];
        if (_toggleLayer.superlayer != nil && [_toggleLayer.presentationLayer hitTest:point]) {
            _carMode = !_carMode;
            [[NSUserDefaults standardUserDefaults] setBool:_carMode forKey:@"IssaCarMode"];
            _wheelAngle = 0;
            [_controllerSupport updateLeftStick:_controller x:0 y:0];
            [_controllerSupport updateFinished:_controller];
            [self updateControls];
            return YES;
        }
        if (_keyboardLayer.superlayer != nil && !_keyboardLayer.hidden &&
            [_keyboardLayer.presentationLayer hitTest:point]) {
            if (self.issaKeyboardHandler) self.issaKeyboardHandler();
            return YES;
        }
        if (_cameraLayer.superlayer != nil && !_cameraLayer.hidden && [_cameraLayer.presentationLayer hitTest:point]) {
            _cameraTouch = touch; _cameraStart = point; return YES;
        }
        if (_gyroLayer.superlayer != nil && !_gyroLayer.hidden && [_gyroLayer.presentationLayer hitTest:point]) {
            [self issaGyroApply:!_gyroOn]; return YES;
        }
        if (_carMode && _gasLayer.superlayer != nil && [_gasLayer.presentationLayer hitTest:point]) {
            float gv=[self issaPedalValue:_gasLayer point:point]; [_controllerSupport updateRightTrigger:_controller right:(uint8_t)(0xFF*gv)]; [self issaPedalFill:_gasFill pedal:_gasLayer value:gv];
            _gasTouch = touch; [_controllerSupport updateFinished:_controller]; return YES;
        }
        if (_carMode && _brakeLayer.superlayer != nil && [_brakeLayer.presentationLayer hitTest:point]) {
            float bv=[self issaPedalValue:_brakeLayer point:point]; [_controllerSupport updateLeftTrigger:_controller left:(uint8_t)(0xFF*bv)]; [self issaPedalFill:_brakeFill pedal:_brakeLayer value:bv];
            _brakeTouch = touch; [_controllerSupport updateFinished:_controller]; return YES;
        }
        if (_carMode && _handLayer.superlayer != nil && [_handLayer.presentationLayer hitTest:point]) {
            [_controllerSupport setButtonFlag:_controller flags:A_FLAG];
            _handTouch = touch; [_controllerSupport updateFinished:_controller]; return YES;
        }
        if (_carMode && _shootLayer.superlayer != nil && [_shootLayer.presentationLayer hitTest:point]) {
            [_controllerSupport setButtonFlag:_controller flags:RB_FLAG];
            _shootTouch = touch; [_controllerSupport updateFinished:_controller]; return YES;
        }
        if (_carMode && _radioLayer.superlayer != nil && !_radioLayer.hidden && [_radioLayer.presentationLayer hitTest:point]) {
            [_controllerSupport setButtonFlag:_controller flags:LEFT_FLAG];
            _radioTouch = touch;
            [_radioTimer invalidate];
            _radioTimer = [NSTimer scheduledTimerWithTimeInterval:0.45 target:self selector:@selector(issaRadioPulse:) userInfo:nil repeats:YES];
            [_controllerSupport updateFinished:_controller]; return YES;
        }
        if (_carMode && _weaponLayer.superlayer != nil && !_weaponLayer.hidden && [_weaponLayer.presentationLayer hitTest:point]) {
            [_controllerSupport setButtonFlag:_controller flags:LB_FLAG];
            _weaponTouch = touch; _weaponDownAt = [NSDate date];
            [_controllerSupport updateFinished:_controller]; return YES;
        }
        if (_carMode && _exitLayer.superlayer != nil && !_exitLayer.hidden && [_exitLayer.presentationLayer hitTest:point]) {
            [_controllerSupport setButtonFlag:_controller flags:Y_FLAG];
            _exitTouch = touch; [_controllerSupport updateFinished:_controller]; return YES;
        }
        if (_carMode && _wheelTouch == nil && _wheelLayer.superlayer != nil && !_wheelLayer.hidden &&
            [_wheelLayer.presentationLayer hitTest:point]) {
            _wheelTouch = touch;
            _wheelLastTouchAngle = [self issaAngleOfPoint:point aroundCenter:_wheelLayer.position];
            return YES;
        }
    }
    BOOL updated = false;
    BOOL stickTouch = false;
    for (UITouch* touch in touches) {
        CGPoint touchLocation = [touch locationInView:_view];
        
        if (_aButton.superlayer != nil && !_aButton.hidden && [_aButton.presentationLayer hitTest:touchLocation]) {
            [_controllerSupport setButtonFlag:_controller flags:A_FLAG];
            _aTouch = touch;
            updated = true;
        } else if (_bButton.superlayer != nil && !_bButton.hidden && [_bButton.presentationLayer hitTest:touchLocation]) {
            [_controllerSupport setButtonFlag:_controller flags:B_FLAG];
            _bTouch = touch;
            updated = true;
        } else if (_xButton.superlayer != nil && !_xButton.hidden && [_xButton.presentationLayer hitTest:touchLocation]) {
            [_controllerSupport setButtonFlag:_controller flags:X_FLAG];
            _xTouch = touch;
            updated = true;
        } else if (_yButton.superlayer != nil && !_yButton.hidden && [_yButton.presentationLayer hitTest:touchLocation]) {
            [_controllerSupport setButtonFlag:_controller flags:Y_FLAG];
            _yTouch = touch;
            updated = true;
        } else if (_upButton.superlayer != nil && !_upButton.hidden && [_upButton.presentationLayer hitTest:touchLocation]) {
            [_controllerSupport setButtonFlag:_controller flags:UP_FLAG];
            _dpadTouch = touch;
            updated = true;
        } else if (_downButton.superlayer != nil && !_downButton.hidden && [_downButton.presentationLayer hitTest:touchLocation]) {
            [_controllerSupport setButtonFlag:_controller flags:DOWN_FLAG];
            _dpadTouch = touch;
            updated = true;
        } else if (_leftButton.superlayer != nil && !_leftButton.hidden && [_leftButton.presentationLayer hitTest:touchLocation]) {
            [_controllerSupport setButtonFlag:_controller flags:LEFT_FLAG];
            _dpadTouch = touch;
            updated = true;
        } else if (_rightButton.superlayer != nil && !_rightButton.hidden && [_rightButton.presentationLayer hitTest:touchLocation]) {
            [_controllerSupport setButtonFlag:_controller flags:RIGHT_FLAG];
            _dpadTouch = touch;
            updated = true;
        } else if (_startButton.superlayer != nil && !_startButton.hidden && [_startButton.presentationLayer hitTest:touchLocation]) {
            [_controllerSupport setButtonFlag:_controller flags:PLAY_FLAG];
            _startTouch = touch;
            updated = true;
        } else if (_selectButton.superlayer != nil && !_selectButton.hidden && [_selectButton.presentationLayer hitTest:touchLocation]) {
            [_controllerSupport setButtonFlag:_controller flags:BACK_FLAG];
            _selectTouch = touch;
            updated = true;
        } else if (_l1Button.superlayer != nil && !_l1Button.hidden && [_l1Button.presentationLayer hitTest:touchLocation]) {
            [_controllerSupport setButtonFlag:_controller flags:LB_FLAG];
            _l1Touch = touch;
            updated = true;
        } else if (_r1Button.superlayer != nil && !_r1Button.hidden && [_r1Button.presentationLayer hitTest:touchLocation]) {
            [_controllerSupport setButtonFlag:_controller flags:RB_FLAG];
            _r1Touch = touch;
            updated = true;
        } else if (_l2Button.superlayer != nil && !_l2Button.hidden && [_l2Button.presentationLayer hitTest:touchLocation]) {
            [_controllerSupport updateLeftTrigger:_controller left:0xFF];
            _l2Touch = touch;
            updated = true;
        } else if (_r2Button.superlayer != nil && !_r2Button.hidden && [_r2Button.presentationLayer hitTest:touchLocation]) {
            [_controllerSupport updateRightTrigger:_controller right:0xFF];
            _r2Touch = touch;
            updated = true;
        } else if (_l3Button.superlayer != nil && !_l3Button.hidden && [_l3Button.presentationLayer hitTest:touchLocation]) {
            if (l3Set) {
                [_controllerSupport clearButtonFlag:_controller flags:LS_CLK_FLAG];
                _l3Button.borderWidth = 0.0f;
            } else {
                [_controllerSupport setButtonFlag:_controller flags:LS_CLK_FLAG];
                _l3Button.borderWidth = 2.0f;
            }
            l3Set = !l3Set;
            _l3Touch = touch;
            updated = true;
        } else if (_r3Button.superlayer != nil && !_r3Button.hidden && [_r3Button.presentationLayer hitTest:touchLocation]) {
            if (r3Set) {
                [_controllerSupport clearButtonFlag:_controller flags:RS_CLK_FLAG];
                _r3Button.borderWidth = 0.0f;
            } else {
                [_controllerSupport setButtonFlag:_controller flags:RS_CLK_FLAG];
                _r3Button.borderWidth = 2.0f;
            }
            r3Set = !r3Set;
            _r3Touch = touch;
            updated = true;
        } else if (_leftStick.superlayer != nil && !_leftStick.hidden && [_leftStick.presentationLayer hitTest:touchLocation]) {
            if (l3TouchStart != nil) {
                // Find elapsed time and convert to milliseconds
                // Use (-) modifier to conversion since receiver is earlier than now
                double l3TouchTime = [l3TouchStart timeIntervalSinceNow] * -1000.0;
                if (l3TouchTime < STICK_CLICK_RATE) {
                    [_controllerSupport setButtonFlag:_controller flags:LS_CLK_FLAG];
                    updated = true;
                }
            }
            _lsTouch = touch;
            stickTouch = true;
        } else if (_rightStick.superlayer != nil && !_rightStick.hidden && [_rightStick.presentationLayer hitTest:touchLocation]) {
            if (r3TouchStart != nil) {
                // Find elapsed time and convert to milliseconds
                // Use (-) modifier to conversion since receiver is earlier than now
                double r3TouchTime = [r3TouchStart timeIntervalSinceNow] * -1000.0;
                if (r3TouchTime < STICK_CLICK_RATE) {
                    [_controllerSupport setButtonFlag:_controller flags:RS_CLK_FLAG];
                    updated = true;
                }
            }
            _rsTouch = touch;
            stickTouch = true;
        }
        if (!updated && !stickTouch && [self isInDeadZone:touch]) {
            [_deadTouches addObject:touch];
            updated = true;
        }
    }
    if (updated) {
        [_controllerSupport updateFinished:_controller];
    }
    return updated || stickTouch;
}

- (BOOL)handleTouchUpEvent:touches {
    if ([self issaHandleEditTouchUp:touches]) {
        return YES;
    }
    BOOL anyHandled = NO;
    BOOL anyHandled = NO;
    for (UITouch* touch in touches) {
        BOOL handled = YES;
        if (touch == _gasTouch) { [_controllerSupport updateRightTrigger:_controller right:0]; [self issaPedalFill:_gasFill pedal:_gasLayer value:0]; _gasTouch = nil; }
        else if (touch == _brakeTouch) { [_controllerSupport updateLeftTrigger:_controller left:0]; [self issaPedalFill:_brakeFill pedal:_brakeLayer value:0]; _brakeTouch = nil; }
        else if (touch == _handTouch) { [_controllerSupport clearButtonFlag:_controller flags:A_FLAG]; _handTouch = nil; }
        else if (touch == _shootTouch) { [_controllerSupport clearButtonFlag:_controller flags:RB_FLAG]; _shootTouch = nil; }
        else if (touch == _cameraTouch) { [_controllerSupport updateRightStick:_controller x:0 y:0]; _cameraTouch = nil; }
        else if (touch == _exitTouch) { [_controllerSupport clearButtonFlag:_controller flags:Y_FLAG]; _exitTouch = nil; }
        else if (touch == _radioTouch) { [_radioTimer invalidate]; _radioTimer = nil; [_controllerSupport clearButtonFlag:_controller flags:LEFT_FLAG]; _radioTouch = nil; }
        else if (touch == _weaponTouch) {
            [_controllerSupport clearButtonFlag:_controller flags:LB_FLAG];
            BOOL tap = _weaponDownAt && [[NSDate date] timeIntervalSinceDate:_weaponDownAt] < 0.30;
            _weaponTouch = nil; _weaponDownAt = nil;
            if (tap) {
                [_controllerSupport setButtonFlag:_controller flags:RIGHT_FLAG];
                [_controllerSupport updateFinished:_controller];
                dispatch_after(dispatch_time(DISPATCH_TIME_NOW, (int64_t)(0.12 * NSEC_PER_SEC)), dispatch_get_main_queue(), ^{
                    [self->_controllerSupport clearButtonFlag:self->_controller flags:RIGHT_FLAG];
                    [self->_controllerSupport updateFinished:self->_controller];
                });
            }
        }
        else handled = NO;
        if (handled) { anyHandled = YES; [_controllerSupport updateFinished:_controller]; }
    }
    if (anyHandled && _wheelTouch == nil) return YES;
    if (_wheelTouch != nil && [touches containsObject:_wheelTouch]) {
        _wheelTouch = nil;
        _wheelAngle = 0;
        [self issaApplyWheelTransform];
        [self issaUpdateWheelSteering];
        return YES;
    }
    BOOL updated = false;
    BOOL touched = false;
    for (UITouch* touch in touches) {
        if (touch == _aTouch) {
            [_controllerSupport clearButtonFlag:_controller flags:A_FLAG];
            _aTouch = nil;
            updated = true;
        } else if (touch == _bTouch) {
            [_controllerSupport clearButtonFlag:_controller flags:B_FLAG];
            _bTouch = nil;
            updated = true;
        } else if (touch == _xTouch) {
            [_controllerSupport clearButtonFlag:_controller flags:X_FLAG];
            _xTouch = nil;
            updated = true;
        } else if (touch == _yTouch) {
            [_controllerSupport clearButtonFlag:_controller flags:Y_FLAG];
            _yTouch = nil;
            updated = true;
        } else if (touch == _dpadTouch) {
            [_controllerSupport clearButtonFlag:_controller
                                          flags:UP_FLAG | DOWN_FLAG | LEFT_FLAG | RIGHT_FLAG];
            _dpadTouch = nil;
            updated = true;
        } else if (touch == _startTouch) {
            [_controllerSupport clearButtonFlag:_controller flags:PLAY_FLAG];
            _startTouch = nil;
            updated = true;
        } else if (touch == _selectTouch) {
            [_controllerSupport clearButtonFlag:_controller flags:BACK_FLAG];
            _selectTouch = nil;
            updated = true;
        } else if (touch == _l1Touch) {
            [_controllerSupport clearButtonFlag:_controller flags:LB_FLAG];
            _l1Touch = nil;
            updated = true;
        } else if (touch == _r1Touch) {
            [_controllerSupport clearButtonFlag:_controller flags:RB_FLAG];
            _r1Touch = nil;
            updated = true;
        } else if (touch == _l2Touch) {
            [_controllerSupport updateLeftTrigger:_controller left:0];
            _l2Touch = nil;
            updated = true;
        } else if (touch == _r2Touch) {
            [_controllerSupport updateRightTrigger:_controller right:0];
            _r2Touch = nil;
            updated = true;
        } else if (touch == _lsTouch) {
            { CGPoint c = [self issaStickCenter:YES]; _leftStick.frame = CGRectMake(c.x - STICK_INNER_SIZE / 2, c.y - STICK_INNER_SIZE / 2, STICK_INNER_SIZE, STICK_INNER_SIZE); }
            [_controllerSupport updateLeftStick:_controller x:0 y:0];
            [_controllerSupport clearButtonFlag:_controller flags:LS_CLK_FLAG];
            l3TouchStart = [NSDate date];
            _lsTouch = nil;
            updated = true;
        } else if (touch == _rsTouch) {
            { CGPoint c = [self issaStickCenter:NO]; _rightStick.frame = CGRectMake(c.x - STICK_INNER_SIZE / 2, c.y - STICK_INNER_SIZE / 2, STICK_INNER_SIZE, STICK_INNER_SIZE); }
            [_controllerSupport updateRightStick:_controller x:0 y:0];
            [_controllerSupport clearButtonFlag:_controller flags:RS_CLK_FLAG];
            r3TouchStart = [NSDate date];
            _rsTouch = nil;
            updated = true;
        }
        else if (touch == _l3Touch) {
            _l3Touch = nil;
            touched = true;
        }
        else if (touch == _r3Touch) {
            _r3Touch = nil;
            touched = true;
        }
        if ([_deadTouches containsObject:touch]) {
            [_deadTouches removeObject:touch];
            updated = true;
        }
    }
    if (updated) {
        [_controllerSupport updateFinished:_controller];
    }
    
    return updated || touched;
}

- (BOOL) isInDeadZone:(UITouch*) touch {
    // Dynamically evaluate deadzones based on the controls
    // on screen at the time
    if (_leftButton.superlayer != nil && [self isDpadDeadZone:touch]) {
        return true;
    }
    else if (_aButton.superlayer != nil && [self isAbxyDeadZone:touch]) {
        return true;
    }
    else if (_l2Button.superlayer != nil && [self isTriggerDeadZone:touch]) {
        return true;
    }
    else if (_l1Button.superlayer != nil && [self isBumperDeadZone:touch]) {
        return true;
    }
    else if (_startButton.superlayer != nil && [self isStartSelectDeadZone:touch]) {
        return true;
    }
    else if (_l3Button.superlayer != nil && [self isL3R3DeadZone:touch]) {
        return true;
    }
    else if (_leftStickBackground.superlayer != nil && [self isStickDeadZone:touch]) {
        return true;
    }
    
    return false;
}

- (BOOL) isDpadDeadZone:(UITouch*) touch {
    return [self isDeadZone:touch
                     startX:_view.bounds.origin.x
                     startY:_upButton.frame.origin.y
                       endX:_rightButton.frame.origin.x + _rightButton.frame.size.width
                       endY:_view.bounds.origin.y + _view.bounds.size.height];
}

- (BOOL) isAbxyDeadZone:(UITouch*) touch {
    return [self isDeadZone:touch
                     startX:_xButton.frame.origin.x
                     startY:_yButton.frame.origin.y
                       endX:_view.bounds.origin.x + _view.bounds.size.width
                       endY:_view.bounds.origin.y + _view.bounds.size.height];
}

- (BOOL) isBumperDeadZone:(UITouch*) touch {
    return [self isDeadZone:touch
                     startX:_view.bounds.origin.x
                     startY:_l2Button.frame.origin.y + _l2Button.frame.size.height
                       endX:_l1Button.frame.origin.x + _l1Button.frame.size.width
                       endY:_upButton.frame.origin.y]
    || [self isDeadZone:touch
                 startX:_r2Button.frame.origin.x
                 startY:_r2Button.frame.origin.y + _r2Button.frame.size.height
                   endX:_view.bounds.origin.x + _view.bounds.size.width
                   endY:_yButton.frame.origin.y];
}

- (BOOL) isTriggerDeadZone:(UITouch*) touch {
    return [self isDeadZone:touch
                     startX:_view.bounds.origin.x
                     startY:_l2Button.frame.origin.y
                       endX:_l2Button.frame.origin.x + _l2Button.frame.size.width
                       endY:_view.bounds.origin.y + _view.bounds.size.height]
    || [self isDeadZone:touch
                 startX:_r2Button.frame.origin.x
                 startY:_r2Button.frame.origin.y
                   endX:_view.bounds.origin.x + _view.bounds.size.width
                   endY:_view.bounds.origin.y + _view.bounds.size.height];
}

- (BOOL) isL3R3DeadZone:(UITouch*) touch {
    return [self isDeadZone:touch
                     startX:_view.bounds.origin.x
                     startY:_l3Button.frame.origin.y
                       endX:_l3Button.frame.origin.x + _l3Button.frame.size.width
                       endY:_view.bounds.origin.y + _view.bounds.size.height]
    || [self isDeadZone:touch
                 startX:_r3Button.frame.origin.x
                 startY:_r3Button.frame.origin.y
                   endX:_view.bounds.origin.x + _view.bounds.size.width
                   endY:_view.bounds.origin.y + _view.bounds.size.height];
}

- (BOOL) isStartSelectDeadZone:(UITouch*) touch {
    return [self isDeadZone:touch
                     startX:_startButton.frame.origin.x
                     startY:_startButton.frame.origin.y
                       endX:_view.bounds.origin.x + _view.bounds.size.width
                       endY:_view.bounds.origin.y + _view.bounds.size.height]
    || [self isDeadZone:touch
                 startX:_view.bounds.origin.x
                 startY:_selectButton.frame.origin.y
                   endX:_selectButton.frame.origin.x + _selectButton.frame.size.width
                   endY:_view.bounds.origin.y + _view.bounds.size.height];
}

- (BOOL) isStickDeadZone:(UITouch*) touch {
    return [self isDeadZone:touch
                     startX:_leftStickBackground.frame.origin.x - 15
                     startY:_leftStickBackground.frame.origin.y - 15
                       endX:_leftStickBackground.frame.origin.x + _leftStickBackground.frame.size.width + 15
                       endY:_view.bounds.origin.y + _view.bounds.size.height]
    || [self isDeadZone:touch
                 startX:_rightStickBackground.frame.origin.x - 15
                 startY:_rightStickBackground.frame.origin.y - 15
                   endX:_rightStickBackground.frame.origin.x + _rightStickBackground.frame.size.width + 15
                   endY:_view.bounds.origin.y + _view.bounds.size.height];
}

- (BOOL) isDeadZone:(UITouch*) touch startX:(float)deadZoneStartX startY:(float)deadZoneStartY endX:(float)deadZoneEndX endY:(float)deadZoneEndY {
    deadZoneStartX -= DEAD_ZONE_PADDING;
    deadZoneStartY -= DEAD_ZONE_PADDING;
    deadZoneEndX += DEAD_ZONE_PADDING;
    deadZoneEndY += DEAD_ZONE_PADDING;
    
    CGPoint touchLocation = [touch locationInView:_view];
    return (touchLocation.x > deadZoneStartX && touchLocation.x < deadZoneEndX
            && touchLocation.y > deadZoneStartY && touchLocation.y < deadZoneEndY);
    
}

@end
