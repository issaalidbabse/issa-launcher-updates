// Download the game's CC0 textures + HDRI from Poly Haven at build time.
// The git repo ships text only (binary assets do not fit the push path);
// Codemagic runs this before preflight so the IPA bundle is complete.
// Textures: Poly Haven (https://polyhaven.com) CC0 1.0 - credit kept in
// assets/LICENSES.txt. API: https://api.polyhaven.com/files/<slug>
// Usage: node packaging/fetch-assets.js [--force]   (FETCH_ONLY=substr to filter)
const fs = require("fs"), path = require("path"), https = require("https"), crypto = require("crypto");
const ROOT = path.join(__dirname, ".."), ASSETS = path.join(ROOT, "assets");
const UA = "IssaCarGame-asset-fetch/1.0 (Issa car game iOS IPA build; CC0 Poly Haven textures)";
const FORCE = process.argv.includes("--force");
const ONLY = process.env.FETCH_ONLY || "";
// [local file, polyhaven slug, map key candidates, resolution, format]
const FILES = [
  ["track_diff.jpg", "asphalt_track", ["Diffuse", "diff"], "2k", "jpg"],
  ["track_diff_4k.jpg", "asphalt_track", ["Diffuse", "diff"], "4k", "jpg"],
  ["track_nor.jpg", "asphalt_track", ["nor_gl"], "2k", "jpg"],
  ["track_nor_4k.jpg", "asphalt_track", ["nor_gl"], "4k", "jpg"],
  ["track_rough.jpg", "asphalt_track", ["Rough", "rough"], "2k", "jpg"],
  ["asphalt_diff.jpg", "asphalt_02", ["Diffuse", "diff"], "2k", "jpg"],
  ["asphalt_diff_4k.jpg", "asphalt_02", ["Diffuse", "diff"], "4k", "jpg"],
  ["asphalt_nor.jpg", "asphalt_02", ["nor_gl"], "2k", "jpg"],
  ["asphalt_nor_4k.jpg", "asphalt_02", ["nor_gl"], "4k", "jpg"],
  ["asphalt_rough.jpg", "asphalt_02", ["Rough", "rough"], "2k", "jpg"],
  ["concrete_diff.jpg", "concrete_floor_worn_001", ["Diffuse", "diff"], "2k", "jpg"],
  ["concrete_diff_4k.jpg", "concrete_floor_worn_001", ["Diffuse", "diff"], "4k", "jpg"],
  ["concrete_nor.jpg", "concrete_floor_worn_001", ["nor_gl"], "2k", "jpg"],
  ["concrete_nor_4k.jpg", "concrete_floor_worn_001", ["nor_gl"], "4k", "jpg"],
  ["concrete_rough.jpg", "concrete_floor_worn_001", ["Rough", "rough"], "2k", "jpg"],
  ["brick_diff.jpg", "brick_wall_001", ["Diffuse", "diff"], "2k", "jpg"],
  ["brick_diff_4k.jpg", "brick_wall_001", ["Diffuse", "diff"], "4k", "jpg"],
  ["brick_nor.jpg", "brick_wall_001", ["nor_gl"], "2k", "jpg"],
  ["brick_nor_4k.jpg", "brick_wall_001", ["nor_gl"], "4k", "jpg"],
  ["brick_rough.jpg", "brick_wall_001", ["Rough", "rough"], "2k", "jpg"],
  ["plaster_diff.jpg", "plastered_wall_02", ["Diffuse", "diff"], "2k", "jpg"],
  ["plaster_diff_4k.jpg", "plastered_wall_02", ["Diffuse", "diff"], "4k", "jpg"],
  ["plaster_nor.jpg", "plastered_wall_02", ["nor_gl"], "2k", "jpg"],
  ["plaster_nor_4k.jpg", "plastered_wall_02", ["nor_gl"], "4k", "jpg"],
  ["plaster_rough.jpg", "plastered_wall_02", ["Rough", "rough"], "2k", "jpg"],
  ["rock_diff.jpg", "rock_face_03", ["Diffuse", "diff"], "2k", "jpg"],
  ["rock_diff_4k.jpg", "rock_face_03", ["Diffuse", "diff"], "4k", "jpg"],
  ["rock_nor.jpg", "rock_face_03", ["nor_gl"], "2k", "jpg"],
  ["rock_nor_4k.jpg", "rock_face_03", ["nor_gl"], "4k", "jpg"],
  ["rock_rough.jpg", "rock_face_03", ["Rough", "rough"], "2k", "jpg"],
  ["roof_diff.jpg", "roof_tiles_14", ["Diffuse", "diff"], "2k", "jpg"],
  ["roof_diff_4k.jpg", "roof_tiles_14", ["Diffuse", "diff"], "4k", "jpg"],
  ["roof_nor.jpg", "roof_tiles_14", ["nor_gl"], "2k", "jpg"],
  ["roof_nor_4k.jpg", "roof_tiles_14", ["nor_gl"], "4k", "jpg"],
  ["roof_rough.jpg", "roof_tiles_14", ["Rough", "rough"], "2k", "jpg"],
  ["grass_diff.jpg", "leafy_grass", ["Diffuse", "diff"], "2k", "jpg"],
  ["grass_diff_4k.jpg", "leafy_grass", ["Diffuse", "diff"], "4k", "jpg"],
  ["grass_nor_4k.jpg", "leafy_grass", ["nor_gl"], "4k", "jpg"],
  ["grass_rough.jpg", "leafy_grass", ["Rough", "rough"], "2k", "jpg"],
  ["grass_nor.jpg", "leafy_grass", ["nor_gl"], "2k", "jpg"],
  ["forest_diff.jpg", "forrest_ground_01", ["Diffuse", "diff"], "2k", "jpg"],
  ["forest_diff_4k.jpg", "forrest_ground_01", ["Diffuse", "diff"], "4k", "jpg"],
  ["forest_nor.jpg", "forrest_ground_01", ["nor_gl"], "2k", "jpg"],
  ["forest_nor_4k.jpg", "forrest_ground_01", ["nor_gl"], "4k", "jpg"],
  ["forest_rough.jpg", "forrest_ground_01", ["Rough", "rough"], "2k", "jpg"],
  ["wood_diff.jpg", "wood_planks_grey", ["Diffuse", "diff"], "2k", "jpg"],
  ["wood_nor.jpg", "wood_planks_grey", ["nor_gl"], "2k", "jpg"],
  ["wood_diff_4k.jpg", "wood_planks_grey", ["Diffuse", "diff"], "4k", "jpg"],
  ["wood_nor_4k.jpg", "wood_planks_grey", ["nor_gl"], "4k", "jpg"],
  ["wood_rough.jpg", "wood_planks_grey", ["Rough", "rough"], "2k", "jpg"],
  ["leather_diff.jpg", "brown_leather", ["Diffuse", "diff"], "2k", "jpg"],
  ["leather_diff_4k.jpg", "brown_leather", ["Diffuse", "diff"], "4k", "jpg"],
  ["leather_nor.jpg", "brown_leather", ["nor_gl"], "2k", "jpg"],
  ["leather_nor_4k.jpg", "brown_leather", ["nor_gl"], "4k", "jpg"],
  ["leather_rough.jpg", "brown_leather", ["Rough", "rough"], "2k", "jpg"],
  ["carpet_diff.jpg", "dirty_carpet", ["Diffuse", "diff"], "2k", "jpg"],
  ["carpet_diff_4k.jpg", "dirty_carpet", ["Diffuse", "diff"], "4k", "jpg"],
  ["carpet_nor.jpg", "dirty_carpet", ["nor_gl"], "2k", "jpg"],
  ["carpet_nor_4k.jpg", "dirty_carpet", ["nor_gl"], "4k", "jpg"],
  ["carpet_rough.jpg", "dirty_carpet", ["Rough", "rough"], "2k", "jpg"],
  ["walnut_diff.jpg", "walnut_veneer", ["Diffuse", "diff"], "2k", "jpg"],
  ["walnut_diff_4k.jpg", "walnut_veneer", ["Diffuse", "diff"], "4k", "jpg"],
  ["walnut_nor.jpg", "walnut_veneer", ["nor_gl"], "2k", "jpg"],
  ["walnut_nor_4k.jpg", "walnut_veneer", ["nor_gl"], "4k", "jpg"],
  ["walnut_rough.jpg", "walnut_veneer", ["Rough", "rough"], "2k", "jpg"],
  ["suede_diff.jpg", "scuba_suede", ["Diffuse", "diff"], "2k", "jpg"],
  ["suede_diff_4k.jpg", "scuba_suede", ["Diffuse", "diff"], "4k", "jpg"],
  ["suede_nor.jpg", "scuba_suede", ["nor_gl"], "2k", "jpg"],
  ["suede_nor_4k.jpg", "scuba_suede", ["nor_gl"], "4k", "jpg"],
  ["suede_rough.jpg", "scuba_suede", ["Rough", "rough"], "2k", "jpg"],
  ["sand_diff.jpg", "sand_01", ["Diffuse", "diff"], "2k", "jpg"],
  ["sand_diff_4k.jpg", "sand_01", ["Diffuse", "diff"], "4k", "jpg"],
  ["sand_nor.jpg", "sand_01", ["nor_gl"], "2k", "jpg"],
  ["sand_nor_4k.jpg", "sand_01", ["nor_gl"], "4k", "jpg"],
  ["sand_rough.jpg", "sand_01", ["Rough", "rough"], "2k", "jpg"],
  ["snow_diff.jpg", "snow_02", ["Diffuse", "diff"], "2k", "jpg"],
  ["snow_diff_4k.jpg", "snow_02", ["Diffuse", "diff"], "4k", "jpg"],
  ["snow_nor.jpg", "snow_02", ["nor_gl"], "2k", "jpg"],
  ["snow_nor_4k.jpg", "snow_02", ["nor_gl"], "4k", "jpg"],
  ["snow_rough.jpg", "snow_02", ["Rough", "rough"], "2k", "jpg"],
  ["metal_nor.jpg", "metal_plate", ["nor_gl"], "2k", "jpg"],
  ["metal_nor_4k.jpg", "metal_plate", ["nor_gl"], "4k", "jpg"],
  ["metal_rough.jpg", "metal_plate", ["Rough", "rough"], "2k", "jpg"],
  ["paving_diff.jpg", "rectangular_paving", ["Diffuse", "diff"], "2k", "jpg"],
  ["paving_diff_4k.jpg", "rectangular_paving", ["Diffuse", "diff"], "4k", "jpg"],
  ["paving_nor.jpg", "rectangular_paving", ["nor_gl"], "2k", "jpg"],
  ["paving_nor_4k.jpg", "rectangular_paving", ["nor_gl"], "4k", "jpg"],
  ["paving_rough.jpg", "rectangular_paving", ["Rough", "rough"], "2k", "jpg"],
  ["rubber_diff.jpg", "rubber_tiles", ["Diffuse", "diff"], "2k", "jpg"],
  ["rubber_diff_4k.jpg", "rubber_tiles", ["Diffuse", "diff"], "4k", "jpg"],
  ["rubber_nor.jpg", "rubber_tiles", ["nor_gl"], "2k", "jpg"],
  ["rubber_nor_4k.jpg", "rubber_tiles", ["nor_gl"], "4k", "jpg"],
  ["rubber_rough.jpg", "rubber_tiles", ["Rough", "rough"], "2k", "jpg"],
  ["gravel_diff.jpg", "gravel_road", ["Diffuse", "diff"], "2k", "jpg"],
  ["gravel_diff_4k.jpg", "gravel_road", ["Diffuse", "diff"], "4k", "jpg"],
  ["gravel_nor.jpg", "gravel_road", ["nor_gl"], "2k", "jpg"],
  ["gravel_nor_4k.jpg", "gravel_road", ["nor_gl"], "4k", "jpg"],
  ["gravel_rough.jpg", "gravel_road", ["Rough", "rough"], "2k", "jpg"],
  ["mud_diff.jpg", "brown_mud", ["Diffuse", "diff"], "2k", "jpg"],
  ["mud_diff_4k.jpg", "brown_mud", ["Diffuse", "diff"], "4k", "jpg"],
  ["mud_nor.jpg", "brown_mud", ["nor_gl"], "2k", "jpg"],
  ["mud_nor_4k.jpg", "brown_mud", ["nor_gl"], "4k", "jpg"],
  ["mud_rough.jpg", "brown_mud", ["Rough", "rough"], "2k", "jpg"],
  ["bark_diff.jpg", "bark_brown_02", ["Diffuse", "diff"], "2k", "jpg"],
  ["bark_diff_4k.jpg", "bark_brown_02", ["Diffuse", "diff"], "4k", "jpg"],
  ["bark_nor.jpg", "bark_brown_02", ["nor_gl"], "2k", "jpg"],
  ["bark_nor_4k.jpg", "bark_brown_02", ["nor_gl"], "4k", "jpg"],
  ["bark_rough.jpg", "bark_brown_02", ["Rough", "rough"], "2k", "jpg"],
  ["leaves_diff.jpg", "forest_leaves_02", ["Diffuse", "diff"], "2k", "jpg"],
  ["leaves_diff_4k.jpg", "forest_leaves_02", ["Diffuse", "diff"], "4k", "jpg"],
  ["leaves_nor.jpg", "forest_leaves_02", ["nor_gl"], "2k", "jpg"],
  ["leaves_nor_4k.jpg", "forest_leaves_02", ["nor_gl"], "4k", "jpg"],
  ["leaves_rough.jpg", "forest_leaves_02", ["Rough", "rough"], "2k", "jpg"],
  ["wool_diff.jpg", "poly_wool_herringbone", ["Diffuse", "diff"], "2k", "jpg"],
  ["wool_diff_4k.jpg", "poly_wool_herringbone", ["Diffuse", "diff"], "4k", "jpg"],
  ["wool_nor.jpg", "poly_wool_herringbone", ["nor_gl"], "2k", "jpg"],
  ["wool_nor_4k.jpg", "poly_wool_herringbone", ["nor_gl"], "4k", "jpg"],
  ["wool_rough.jpg", "poly_wool_herringbone", ["Rough", "rough"], "2k", "jpg"],
  ["cord_diff.jpg", "ribbed_corduroy", ["Diffuse", "diff"], "2k", "jpg"],
  ["cord_diff_4k.jpg", "ribbed_corduroy", ["Diffuse", "diff"], "4k", "jpg"],
  ["cord_nor.jpg", "ribbed_corduroy", ["nor_gl"], "2k", "jpg"],
  ["cord_nor_4k.jpg", "ribbed_corduroy", ["nor_gl"], "4k", "jpg"],
  ["cord_rough.jpg", "ribbed_corduroy", ["Rough", "rough"], "2k", "jpg"],
  ["wheel_diff.jpg", "fabric_leather_02", ["Diffuse", "diff"], "2k", "jpg"],
  ["wheel_diff_4k.jpg", "fabric_leather_02", ["Diffuse", "diff"], "4k", "jpg"],
  ["wheel_nor.jpg", "fabric_leather_02", ["nor_gl"], "2k", "jpg"],
  ["wheel_nor_4k.jpg", "fabric_leather_02", ["nor_gl"], "4k", "jpg"],
  ["wheel_rough.jpg", "fabric_leather_02", ["Rough", "rough"], "2k", "jpg"],
  ["belt_diff.jpg", "denim_fabric", ["Diffuse", "diff"], "2k", "jpg"],
  ["belt_diff_4k.jpg", "denim_fabric", ["Diffuse", "diff"], "4k", "jpg"],
  ["belt_nor.jpg", "denim_fabric", ["nor_gl"], "2k", "jpg"],
  ["belt_nor_4k.jpg", "denim_fabric", ["nor_gl"], "4k", "jpg"],
  ["belt_rough.jpg", "denim_fabric", ["Rough", "rough"], "2k", "jpg"],
  ["velvet_diff.jpg", "velour_velvet", ["Diffuse", "diff"], "2k", "jpg"],
  ["velvet_diff_4k.jpg", "velour_velvet", ["Diffuse", "diff"], "4k", "jpg"],
  ["velvet_nor.jpg", "velour_velvet", ["nor_gl"], "2k", "jpg"],
  ["velvet_nor_4k.jpg", "velour_velvet", ["nor_gl"], "4k", "jpg"],
  ["velvet_rough.jpg", "velour_velvet", ["Rough", "rough"], "2k", "jpg"],
  ["plaid_diff.jpg", "fabric_pattern_05", ["col_01"], "2k", "jpg"],
  ["plaid_diff_4k.jpg", "fabric_pattern_05", ["col_01"], "4k", "jpg"],
  ["plaid_nor.jpg", "fabric_pattern_05", ["nor_gl"], "2k", "jpg"],
  ["plaid_nor_4k.jpg", "fabric_pattern_05", ["nor_gl"], "4k", "jpg"],
  ["plaid_rough.jpg", "fabric_pattern_05", ["Rough", "rough"], "2k", "jpg"],
  ["jacquard_diff.jpg", "quatrefoil_jacquard_fabric", ["Diffuse", "diff"], "2k", "jpg"],
  ["jacquard_diff_4k.jpg", "quatrefoil_jacquard_fabric", ["Diffuse", "diff"], "4k", "jpg"],
  ["jacquard_nor.jpg", "quatrefoil_jacquard_fabric", ["nor_gl"], "2k", "jpg"],
  ["jacquard_nor_4k.jpg", "quatrefoil_jacquard_fabric", ["nor_gl"], "4k", "jpg"],
  ["jacquard_rough.jpg", "quatrefoil_jacquard_fabric", ["Rough", "rough"], "2k", "jpg"],
  ["waffle_nor.jpg", "waffle_pique_cotton", ["nor_gl"], "2k", "jpg"],
  ["waffle_nor_4k.jpg", "waffle_pique_cotton", ["nor_gl"], "4k", "jpg"],
  ["waffle_rough.jpg", "waffle_pique_cotton", ["Rough", "rough"], "2k", "jpg"],
  ["boucle_diff.jpg", "wool_boucle", ["Diffuse", "diff"], "2k", "jpg"],
  ["boucle_diff_4k.jpg", "wool_boucle", ["Diffuse", "diff"], "4k", "jpg"],
  ["boucle_nor.jpg", "wool_boucle", ["nor_gl"], "2k", "jpg"],
  ["boucle_nor_4k.jpg", "wool_boucle", ["nor_gl"], "4k", "jpg"],
  ["boucle_rough.jpg", "wool_boucle", ["Rough", "rough"], "2k", "jpg"],
  ["linen_diff.jpg", "fabric_pattern_07", ["col_03"], "2k", "jpg"],
  ["linen_diff_4k.jpg", "fabric_pattern_07", ["col_03"], "4k", "jpg"],
  ["linen_nor.jpg", "fabric_pattern_07", ["nor_gl"], "2k", "jpg"],
  ["linen_nor_4k.jpg", "fabric_pattern_07", ["nor_gl"], "4k", "jpg"],
  ["linen_rough.jpg", "fabric_pattern_07", ["Rough", "rough"], "2k", "jpg"],
  ["insert_diff.jpg", "denim_fabric_03", ["col_01", "Diffuse", "diff", "col_02", "col_03"], "2k", "jpg"],
  ["insert_diff_4k.jpg", "denim_fabric_03", ["col_01", "Diffuse", "diff", "col_02", "col_03"], "4k", "jpg"],
  ["insert_nor.jpg", "denim_fabric_03", ["nor_gl"], "2k", "jpg"],
  ["insert_nor_4k.jpg", "denim_fabric_03", ["nor_gl"], "4k", "jpg"],
  ["insert_rough.jpg", "denim_fabric_03", ["Rough", "rough"], "2k", "jpg"],
  ["plate_diff.jpg", "metal_plate", ["Diffuse", "diff", "col_01"], "2k", "jpg"],
  ["plate_diff_4k.jpg", "metal_plate", ["Diffuse", "diff", "col_01"], "4k", "jpg"],
  ["heatmetal_diff.jpg", "rusty_metal_04", ["Diffuse", "diff", "col_01"], "2k", "jpg"],
  ["heatmetal_diff_4k.jpg", "rusty_metal_04", ["Diffuse", "diff", "col_01"], "4k", "jpg"],
  ["heatmetal_nor.jpg", "rusty_metal_04", ["nor_gl"], "2k", "jpg"],
  ["heatmetal_nor_4k.jpg", "rusty_metal_04", ["nor_gl"], "4k", "jpg"],
  ["heatmetal_rough.jpg", "rusty_metal_04", ["Rough", "rough"], "2k", "jpg"],
  ["trim_diff.jpg", "fabric_leather_01", ["Diffuse", "diff", "col_01"], "2k", "jpg"],
  ["trim_diff_4k.jpg", "fabric_leather_01", ["Diffuse", "diff", "col_01"], "4k", "jpg"],
  ["trim_nor.jpg", "fabric_leather_01", ["nor_gl"], "2k", "jpg"],
  ["trim_nor_4k.jpg", "fabric_leather_01", ["nor_gl"], "4k", "jpg"],
  ["trim_rough.jpg", "fabric_leather_01", ["Rough", "rough"], "2k", "jpg"],
  ["liner_diff.jpg", "rubberized_track", ["Diffuse", "diff", "col_01"], "2k", "jpg"],
  ["liner_diff_4k.jpg", "rubberized_track", ["Diffuse", "diff", "col_01"], "4k", "jpg"],
  ["liner_nor.jpg", "rubberized_track", ["nor_gl"], "2k", "jpg"],
  ["liner_nor_4k.jpg", "rubberized_track", ["nor_gl"], "4k", "jpg"],
  ["liner_rough.jpg", "rubberized_track", ["Rough", "rough"], "2k", "jpg"],
  ["engine_diff.jpg", "metal_plate_02", ["Diffuse", "diff", "col_01"], "2k", "jpg"],
  ["engine_diff_4k.jpg", "metal_plate_02", ["Diffuse", "diff", "col_01"], "4k", "jpg"],
  ["engine_nor.jpg", "metal_plate_02", ["nor_gl"], "2k", "jpg"],
  ["engine_nor_4k.jpg", "metal_plate_02", ["nor_gl"], "4k", "jpg"],
  ["engine_rough.jpg", "metal_plate_02", ["Rough", "rough"], "2k", "jpg"],
  ["carbon_diff.jpg", "denim_fabric_04", ["Diffuse", "diff", "col_01"], "2k", "jpg"],
  ["carbon_diff_4k.jpg", "denim_fabric_04", ["Diffuse", "diff", "col_01"], "4k", "jpg"],
  ["carbon_nor.jpg", "denim_fabric_04", ["nor_gl"], "2k", "jpg"],
  ["carbon_nor_4k.jpg", "denim_fabric_04", ["nor_gl"], "4k", "jpg"],
  ["carbon_rough.jpg", "denim_fabric_04", ["Rough", "rough"], "2k", "jpg"],
  ["chrome_diff.jpg", "metal_plate_03", ["Diffuse", "diff", "col_01"], "2k", "jpg"],
  ["chrome_diff_4k.jpg", "metal_plate_03", ["Diffuse", "diff", "col_01"], "4k", "jpg"],
  ["chrome_nor.jpg", "metal_plate_03", ["nor_gl"], "2k", "jpg"],
  ["chrome_nor_4k.jpg", "metal_plate_03", ["nor_gl"], "4k", "jpg"],
  ["chrome_rough.jpg", "metal_plate_03", ["Rough", "rough"], "2k", "jpg"],
  ["susp_diff.jpg", "rusty_metal_02", ["Diffuse", "diff", "col_01"], "2k", "jpg"],
  ["susp_diff_4k.jpg", "rusty_metal_02", ["Diffuse", "diff", "col_01"], "4k", "jpg"],
  ["susp_nor.jpg", "rusty_metal_02", ["nor_gl"], "2k", "jpg"],
  ["susp_nor_4k.jpg", "rusty_metal_02", ["nor_gl"], "4k", "jpg"],
  ["susp_rough.jpg", "rusty_metal_02", ["Rough", "rough"], "2k", "jpg"],
  ["bay_diff.jpg", "rusty_metal_03", ["Diffuse", "diff", "col_01"], "2k", "jpg"],
  ["bay_diff_4k.jpg", "rusty_metal_03", ["Diffuse", "diff", "col_01"], "4k", "jpg"],
  ["bay_nor.jpg", "rusty_metal_03", ["nor_gl"], "2k", "jpg"],
  ["bay_nor_4k.jpg", "rusty_metal_03", ["nor_gl"], "4k", "jpg"],
  ["bay_rough.jpg", "rusty_metal_03", ["Rough", "rough"], "2k", "jpg"],
  ["rad_diff.jpg", "metal_grate_rusty", ["Diffuse", "diff"], "2k", "jpg"],
  ["rad_diff_4k.jpg", "metal_grate_rusty", ["Diffuse", "diff"], "4k", "jpg"],
  ["rad_nor.jpg", "metal_grate_rusty", ["nor_gl"], "2k", "jpg"],
  ["rad_nor_4k.jpg", "metal_grate_rusty", ["nor_gl"], "4k", "jpg"],
  ["rad_rough.jpg", "metal_grate_rusty", ["Rough", "rough"], "2k", "jpg"],
  ["caliper_diff.jpg", "blue_metal_plate", ["Diffuse", "diff"], "2k", "jpg"],
  ["caliper_diff_4k.jpg", "blue_metal_plate", ["Diffuse", "diff"], "4k", "jpg"],
  ["caliper_nor.jpg", "blue_metal_plate", ["nor_gl"], "2k", "jpg"],
  ["caliper_nor_4k.jpg", "blue_metal_plate", ["nor_gl"], "4k", "jpg"],
  ["caliper_rough.jpg", "blue_metal_plate", ["Rough", "rough"], "2k", "jpg"],
  ["shutter_diff.jpg", "painted_metal_shutter", ["Diffuse", "diff"], "2k", "jpg"],
  ["shutter_diff_4k.jpg", "painted_metal_shutter", ["Diffuse", "diff"], "4k", "jpg"],
  ["shutter_nor.jpg", "painted_metal_shutter", ["nor_gl"], "2k", "jpg"],
  ["shutter_nor_4k.jpg", "painted_metal_shutter", ["nor_gl"], "4k", "jpg"],
  ["shutter_rough.jpg", "painted_metal_shutter", ["Rough", "rough"], "2k", "jpg"],
  ["exhaust_diff.jpg", "rusty_metal_05", ["Diffuse", "diff"], "2k", "jpg"],
  ["exhaust_diff_4k.jpg", "rusty_metal_05", ["Diffuse", "diff"], "4k", "jpg"],
  ["exhaust_nor.jpg", "rusty_metal_05", ["nor_gl"], "2k", "jpg"],
  ["exhaust_nor_4k.jpg", "rusty_metal_05", ["nor_gl"], "4k", "jpg"],
  ["exhaust_rough.jpg", "rusty_metal_05", ["Rough", "rough"], "2k", "jpg"],
  ["under_diff.jpg", "rusty_painted_metal", ["Diffuse", "diff"], "2k", "jpg"],
  ["under_diff_4k.jpg", "rusty_painted_metal", ["Diffuse", "diff"], "4k", "jpg"],
  ["under_nor.jpg", "rusty_painted_metal", ["nor_gl"], "2k", "jpg"],
  ["under_nor_4k.jpg", "rusty_painted_metal", ["nor_gl"], "4k", "jpg"],
  ["under_rough.jpg", "rusty_painted_metal", ["Rough", "rough"], "2k", "jpg"],
  ["dent_diff.jpg", "rusty_metal", ["Diffuse", "diff"], "2k", "jpg"],
  ["dent_diff_4k.jpg", "rusty_metal", ["Diffuse", "diff"], "4k", "jpg"],
  ["dent_nor.jpg", "rusty_metal", ["nor_gl"], "2k", "jpg"],
  ["dent_nor_4k.jpg", "rusty_metal", ["nor_gl"], "4k", "jpg"],
  ["dent_rough.jpg", "rusty_metal", ["Rough", "rough"], "2k", "jpg"],
  ["airbag_diff.jpg", "denim_fabric_06", ["Diffuse", "diff"], "2k", "jpg"],
  ["airbag_diff_4k.jpg", "denim_fabric_06", ["Diffuse", "diff"], "4k", "jpg"],
  ["airbag_nor.jpg", "denim_fabric_06", ["nor_gl"], "2k", "jpg"],
  ["airbag_nor_4k.jpg", "denim_fabric_06", ["nor_gl"], "4k", "jpg"],
  ["airbag_rough.jpg", "denim_fabric_06", ["Rough", "rough"], "2k", "jpg"],
  ["lens_diff.jpg", "corrugated_iron", ["Diffuse", "diff"], "2k", "jpg"],
  ["lens_diff_4k.jpg", "corrugated_iron", ["Diffuse", "diff"], "4k", "jpg"],
  ["lens_nor.jpg", "corrugated_iron", ["nor_gl"], "2k", "jpg"],
  ["lens_nor_4k.jpg", "corrugated_iron", ["nor_gl"], "4k", "jpg"],
  ["lens_rough.jpg", "corrugated_iron", ["Rough", "rough"], "2k", "jpg"],
  ["cotton_nor.jpg", "cotton_jersey", ["nor_gl"], "2k", "jpg"],
  ["cotton_nor_4k.jpg", "cotton_jersey", ["nor_gl"], "4k", "jpg"],
  ["cotton_rough.jpg", "cotton_jersey", ["Rough", "rough"], "2k", "jpg"],
  ["dusk_1k.hdr", "venice_sunset", ["hdri"], "1k", "hdr"],
];
async function get(url, asJson, attempt = 1) {
  try { return await getOnce(url, asJson); }
  catch (e) {
    if (attempt >= 4) throw e;
    console.log("retry", attempt, url.split("/").pop(), "-", e.message);
    await new Promise((r) => setTimeout(r, 1500 * attempt));
    return get(url, asJson, attempt + 1);
  }
}
function getOnce(url, asJson) {
  return new Promise((resolve, reject) => {
    https.get(url, { headers: { "User-Agent": UA } }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location)
        return resolve(getOnce(res.headers.location, asJson));
      if (res.statusCode !== 200) return reject(new Error(url + " -> HTTP " + res.statusCode));
      const chunks = [];
      res.on("data", (c) => chunks.push(c));
      res.on("end", () => {
        const buf = Buffer.concat(chunks);
        resolve(asJson ? JSON.parse(buf.toString("utf8")) : buf);
      });
    }).on("error", reject);
  });
}
async function main() {
  fs.mkdirSync(ASSETS, { recursive: true });
  const trees = {};
  let fetched = 0, skipped = 0, bytes = 0;
  for (const [local, slug, keys, res, fmt] of FILES) {
    if (ONLY && !local.includes(ONLY)) continue;
    const dest = path.join(ASSETS, local);
    if (!FORCE && fs.existsSync(dest) && fs.statSync(dest).size > 10000) { skipped++; continue; }
    if (!trees[slug]) trees[slug] = await get("https://api.polyhaven.com/files/" + slug, true);
    let entry = null;
    for (const k of keys) {
      const byRes = trees[slug][k];
      if (byRes && byRes[res] && byRes[res][fmt]) { entry = byRes[res][fmt]; break; }
    }
    if (!entry) throw new Error("Poly Haven file not found: " + slug + " " + keys.join("/") + " " + res + " " + fmt);
    const buf = await get(entry.url, false);
    if (entry.md5) {
      const md5 = crypto.createHash("md5").update(buf).digest("hex");
      if (md5 !== entry.md5) throw new Error("md5 mismatch for " + local + ": " + md5 + " != " + entry.md5);
    }
    if (entry.size && buf.length !== entry.size)
      throw new Error("size mismatch for " + local + ": " + buf.length + " != " + entry.size);
    fs.writeFileSync(dest, buf);
    fetched++; bytes += buf.length;
    console.log("fetched", local, (buf.length / 1048576).toFixed(2) + "MB", "from", slug);
  }
  console.log(`fetch-assets done: ${fetched} fetched (${(bytes / 1048576).toFixed(1)}MB), ${skipped} already present. Textures by Poly Haven (CC0).`);
}
main().catch((e) => { console.error("fetch-assets FAILED:", e.message); process.exit(1); });

