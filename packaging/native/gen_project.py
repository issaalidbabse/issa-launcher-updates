#!/usr/bin/env python3
"""Generate a minimal Xcode project for the native Swift shell.

No Capacitor/Cordova/pods. One app target: AppDelegate.swift + Info.plist +
Assets.xcassets (new icon, generated at build time) + LaunchScreen + the
www folder reference (full realistic textures, copied by build-www.js and
staged into App/www by the Codemagic workflow before xcodebuild).
Version/build are read from ../../version.json so they always match the game.
"""
import json, os, sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
version = json.load(open(os.path.join(ROOT, "version.json")))["version"]
parts = version.split(".")
build = int(parts[0]) * 100 + int(parts[1]) if len(parts) > 1 else 1

PBXPROJ = """// !$*UTF8*$!
{
	archiveVersion = 1;
	classes = {
	};
	objectVersion = 56;
	objects = {

/* Begin PBXBuildFile section */
		AA0000000000000000000001 /* AppDelegate.swift in Sources */ = {isa = PBXBuildFile; fileRef = AA0000000000000000000011 /* AppDelegate.swift */; };
		AA0000000000000000000002 /* Assets.xcassets in Resources */ = {isa = PBXBuildFile; fileRef = AA0000000000000000000012 /* Assets.xcassets */; };
		AA0000000000000000000003 /* LaunchScreen.storyboard in Resources */ = {isa = PBXBuildFile; fileRef = AA0000000000000000000013 /* LaunchScreen.storyboard */; };
		AA0000000000000000000004 /* www in Resources */ = {isa = PBXBuildFile; fileRef = AA0000000000000000000014 /* www */; };
/* End PBXBuildFile section */

/* Begin PBXFileReference section */
		AA0000000000000000000010 /* IssaCarGame.app */ = {isa = PBXFileReference; explicitFileType = wrapper.application; includeInIndex = 0; path = IssaCarGame.app; sourceTree = BUILT_PRODUCTS_DIR; };
		AA0000000000000000000011 /* AppDelegate.swift */ = {isa = PBXFileReference; lastKnownFileType = sourcecode.swift; path = AppDelegate.swift; sourceTree = "<group>"; };
		AA0000000000000000000012 /* Assets.xcassets */ = {isa = PBXFileReference; lastKnownFileType = folder.assetcatalog; path = Assets.xcassets; sourceTree = "<group>"; };
		AA0000000000000000000013 /* LaunchScreen.storyboard */ = {isa = PBXFileReference; lastKnownFileType = file.storyboard; path = Base.lproj/LaunchScreen.storyboard; sourceTree = "<group>"; };
		AA0000000000000000000014 /* www */ = {isa = PBXFileReference; lastKnownFileType = folder; path = www; sourceTree = "<group>"; };
		AA0000000000000000000015 /* Info.plist */ = {isa = PBXFileReference; lastKnownFileType = text.plist.xml; path = Info.plist; sourceTree = "<group>"; };
/* End PBXFileReference section */

/* Begin PBXFrameworksBuildPhase section */
		AA0000000000000000000020 /* Frameworks */ = {
			isa = PBXFrameworksBuildPhase;
			buildActionMask = 2147483647;
			files = (
			);
			runOnlyForDeploymentPostprocessing = 0;
		};
/* End PBXFrameworksBuildPhase section */

/* Begin PBXGroup section */
		AA0000000000000000000030 = {
			isa = PBXGroup;
			children = (
				AA0000000000000000000031 /* App */,
				AA0000000000000000000032 /* Products */,
			);
			sourceTree = "<group>";
		};
		AA0000000000000000000031 /* App */ = {
			isa = PBXGroup;
			children = (
				AA0000000000000000000011 /* AppDelegate.swift */,
				AA0000000000000000000012 /* Assets.xcassets */,
				AA0000000000000000000013 /* LaunchScreen.storyboard */,
				AA0000000000000000000014 /* www */,
				AA0000000000000000000015 /* Info.plist */,
			);
			path = App;
			sourceTree = "<group>";
		};
		AA0000000000000000000032 /* Products */ = {
			isa = PBXGroup;
			children = (
				AA0000000000000000000010 /* IssaCarGame.app */,
			);
			name = Products;
			sourceTree = "<group>";
		};
/* End PBXGroup section */

/* Begin PBXNativeTarget section */
		AA0000000000000000000040 /* IssaCarGame */ = {
			isa = PBXNativeTarget;
			buildConfigurationList = AA0000000000000000000050 /* Build configuration list for PBXNativeTarget "IssaCarGame" */;
			buildPhases = (
				AA0000000000000000000060 /* Sources */,
				AA0000000000000000000020 /* Frameworks */,
				AA0000000000000000000061 /* Resources */,
			);
			buildRules = (
			);
			dependencies = (
			);
			name = IssaCarGame;
			productName = IssaCarGame;
			productReference = AA0000000000000000000010 /* IssaCarGame.app */;
			productType = "com.apple.product-type.application";
		};
/* End PBXNativeTarget section */

/* Begin PBXProject section */
		AA0000000000000000000070 /* Project object */ = {
			isa = PBXProject;
			attributes = {
				BuildIndependentTargetsInParallel = 1;
				LastSwiftUpdateCheck = 1500;
				LastUpgradeCheck = 1500;
				TargetAttributes = {
					AA0000000000000000000040 = {
						CreatedOnToolsVersion = 15.0;
					};
				};
			};
			buildConfigurationList = AA0000000000000000000051 /* Build configuration list for PBXProject "IssaCarGame" */;
			compatibilityVersion = "Xcode 14.0";
			developmentRegion = ar;
			hasScannedForEncodings = 0;
			knownRegions = (
				ar,
				Base,
			);
			mainGroup = AA0000000000000000000030;
			productRefGroup = AA0000000000000000000032 /* Products */;
			projectDirPath = "";
			projectRoot = "";
			targets = (
				AA0000000000000000000040 /* IssaCarGame */,
			);
		};
/* End PBXProject section */

/* Begin PBXResourcesBuildPhase section */
		AA0000000000000000000061 /* Resources */ = {
			isa = PBXResourcesBuildPhase;
			buildActionMask = 2147483647;
			files = (
				AA0000000000000000000002 /* Assets.xcassets in Resources */,
				AA0000000000000000000003 /* LaunchScreen.storyboard in Resources */,
				AA0000000000000000000004 /* www in Resources */,
			);
			runOnlyForDeploymentPostprocessing = 0;
		};
/* End PBXResourcesBuildPhase section */

/* Begin PBXSourcesBuildPhase section */
		AA0000000000000000000060 /* Sources */ = {
			isa = PBXSourcesBuildPhase;
			buildActionMask = 2147483647;
			files = (
				AA0000000000000000000001 /* AppDelegate.swift in Sources */,
			);
			runOnlyForDeploymentPostprocessing = 0;
		};
/* End PBXSourcesBuildPhase section */

/* Begin XCBuildConfiguration section */
		AA0000000000000000000080 /* Debug */ = {
			isa = XCBuildConfiguration;
			buildSettings = {
				ALWAYS_SEARCH_USER_PATHS = NO;
				IPHONEOS_DEPLOYMENT_TARGET = 15.0;
				SWIFT_VERSION = 5.0;
			};
			name = Debug;
		};
		AA0000000000000000000081 /* Release */ = {
			isa = XCBuildConfiguration;
			buildSettings = {
				ALWAYS_SEARCH_USER_PATHS = NO;
				IPHONEOS_DEPLOYMENT_TARGET = 15.0;
				SWIFT_VERSION = 5.0;
			};
			name = Release;
		};
		AA0000000000000000000082 /* Debug */ = {
			isa = XCBuildConfiguration;
			buildSettings = {
				ASSETCATALOG_COMPILER_APPICON_NAME = AppIcon;
				CODE_SIGNING_ALLOWED = NO;
				CODE_SIGNING_REQUIRED = NO;
				CURRENT_PROJECT_VERSION = __BUILD__;
				GENERATE_INFOPLIST_FILE = NO;
				INFOPLIST_FILE = App/Info.plist;
				IPHONEOS_DEPLOYMENT_TARGET = 15.0;
				LD_RUNPATH_SEARCH_PATHS = (
					"$(inherited)",
					"@executable_path/Frameworks",
				);
				MARKETING_VERSION = __VERSION__;
				PRODUCT_BUNDLE_IDENTIFIER = com.issa.cargame;
				PRODUCT_NAME = IssaCarGame;
				SWIFT_VERSION = 5.0;
				TARGETED_DEVICE_FAMILY = "1,2";
			};
			name = Debug;
		};
		AA0000000000000000000083 /* Release */ = {
			isa = XCBuildConfiguration;
			buildSettings = {
				ASSETCATALOG_COMPILER_APPICON_NAME = AppIcon;
				CODE_SIGNING_ALLOWED = NO;
				CODE_SIGNING_REQUIRED = NO;
				CURRENT_PROJECT_VERSION = __BUILD__;
				GENERATE_INFOPLIST_FILE = NO;
				INFOPLIST_FILE = App/Info.plist;
				IPHONEOS_DEPLOYMENT_TARGET = 15.0;
				LD_RUNPATH_SEARCH_PATHS = (
					"$(inherited)",
					"@executable_path/Frameworks",
				);
				MARKETING_VERSION = __VERSION__;
				PRODUCT_BUNDLE_IDENTIFIER = com.issa.cargame;
				PRODUCT_NAME = IssaCarGame;
				SWIFT_VERSION = 5.0;
				TARGETED_DEVICE_FAMILY = "1,2";
			};
			name = Release;
		};
/* End XCBuildConfiguration section */

/* Begin XCConfigurationList section */
		AA0000000000000000000050 /* Build configuration list for PBXNativeTarget "IssaCarGame" */ = {
			isa = XCConfigurationList;
			buildConfigurations = (
				AA0000000000000000000082 /* Debug */,
				AA0000000000000000000083 /* Release */,
			);
			defaultConfigurationIsVisible = 0;
			defaultConfigurationName = Release;
		};
		AA0000000000000000000051 /* Build configuration list for PBXProject "IssaCarGame" */ = {
			isa = XCConfigurationList;
			buildConfigurations = (
				AA0000000000000000000080 /* Debug */,
				AA0000000000000000000081 /* Release */,
			);
			defaultConfigurationIsVisible = 0;
			defaultConfigurationName = Release;
		};
/* End XCConfigurationList section */
	};
	rootObject = AA0000000000000000000070 /* Project object */;
}
"""

out_dir = os.path.join(HERE, "IssaCarGame.xcodeproj")
os.makedirs(out_dir, exist_ok=True)
text = PBXPROJ.replace("__VERSION__", version).replace("__BUILD__", str(build))
with open(os.path.join(out_dir, "project.pbxproj"), "w") as f:
    f.write(text)
print(f"native project generated: version {version} build {build}")
