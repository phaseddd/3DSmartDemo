"""
P1 compatibility spike — disposable scene, test building with image-backed PBR
(base-color + normal maps), twinId extras, raw GLB export.

Does NOT modify campus_master.blend permanently; writes disposable output to
the external local run store.

Usage (CLI):
  blender --background --python Blender/scripts/00_compatibility_spike.py
"""
from __future__ import annotations

import math
import os
import sys
from pathlib import Path

import bpy

# ---------------------------------------------------------------------------
# Paths: source stays in the project; disposable output stays outside it.
# ---------------------------------------------------------------------------
PROJECT_ROOT = Path(__file__).resolve().parents[2]
RUN_STORE = Path(
    os.environ.get(
        "THREEDSMART_RUN_ROOT",
        str(PROJECT_ROOT.parent / f"{PROJECT_ROOT.name}.local" / "runs"),
    )
)
RUN_ROOT = RUN_STORE / "p1-compatibility"
CHECKPOINT = str(RUN_ROOT / "checkpoints" / "p1_compat_spike.blend")
EXPORT_DIR = str(RUN_ROOT / "exports" / "raw")
EXPORT_GLB = str(Path(EXPORT_DIR) / "p1_test_building.glb")
TEX_DIR = str(RUN_ROOT / "textures")
BASECOLOR_PNG = str(Path(TEX_DIR) / "test_bld_basecolor.png")
NORMAL_PNG = str(Path(TEX_DIR) / "test_bld_normal.png")
SCREENSHOT_DIR = str(RUN_ROOT / "screenshots")
SCREENSHOT = str(Path(SCREENSHOT_DIR) / "P1-spike-building.png")

TWIN_ID = "TEST-BLD-01"
CATEGORY = "building"
ZONE_ID = "ZON-SPIKE"
TEX_SIZE = 128


def _clear_scene() -> None:
    """Start from an empty disposable scene (do not open campus_master)."""
    bpy.ops.wm.read_factory_settings(use_empty=True)

    if not bpy.data.scenes:
        bpy.data.scenes.new("P1SpikeScene")

    scene = bpy.context.scene
    for obj in list(bpy.data.objects):
        bpy.data.objects.remove(obj, do_unlink=True)
    for block in list(bpy.data.meshes):
        bpy.data.meshes.remove(block)
    for block in list(bpy.data.materials):
        bpy.data.materials.remove(block)
    for block in list(bpy.data.images):
        bpy.data.images.remove(block)
    for block in list(bpy.data.lights):
        bpy.data.lights.remove(block)
    for block in list(bpy.data.cameras):
        bpy.data.cameras.remove(block)

    scene.unit_settings.system = "METRIC"
    scene.unit_settings.scale_length = 1.0


def _write_deterministic_pngs() -> tuple[str, str]:
    """
    Generate small deterministic base-color (sRGB) and normal (non-color) PNGs
    via Blender image API so export has real image textures.
    """
    os.makedirs(TEX_DIR, exist_ok=True)
    n = TEX_SIZE

    # --- base color: cool concrete checker ---
    base = bpy.data.images.new("p1_test_basecolor", width=n, height=n, alpha=False)
    base.colorspace_settings.name = "sRGB"
    pixels = [0.0] * (n * n * 4)
    for y in range(n):
        for x in range(n):
            i = (y * n + x) * 4
            tile = ((x // 16) + (y // 16)) % 2
            # Slight cyan-gray panel variation (visible base-color identity)
            if tile == 0:
                r, g, b = 0.62, 0.68, 0.72
            else:
                r, g, b = 0.48, 0.54, 0.60
            # Mild vertical stripe so compression artifacts are detectable
            if (x % 32) < 2:
                r, g, b = r * 0.85, g * 0.9, min(1.0, b * 1.05)
            pixels[i : i + 4] = [r, g, b, 1.0]
    base.pixels.foreach_set(pixels)
    base.filepath_raw = BASECOLOR_PNG
    base.file_format = "PNG"
    base.save()
    print("TEX_BASECOLOR", BASECOLOR_PNG, "exists", os.path.exists(BASECOLOR_PNG), "size", os.path.getsize(BASECOLOR_PNG) if os.path.exists(BASECOLOR_PNG) else 0)

    # --- normal map: mostly flat + sine bump ridges (OpenGL-style) ---
    nrm = bpy.data.images.new("p1_test_normal", width=n, height=n, alpha=False)
    nrm.colorspace_settings.name = "Non-Color"
    npx = [0.0] * (n * n * 4)
    for y in range(n):
        for x in range(n):
            i = (y * n + x) * 4
            # Perturb normal in tangent space: base (0.5, 0.5, 1.0) encoding
            u = x / max(n - 1, 1)
            v = y / max(n - 1, 1)
            dx = 0.12 * math.sin(u * math.pi * 8.0)
            dy = 0.08 * math.cos(v * math.pi * 6.0)
            nx = 0.5 + 0.5 * max(-1.0, min(1.0, dx))
            ny = 0.5 + 0.5 * max(-1.0, min(1.0, dy))
            nz = 1.0  # keep Z strong
            npx[i : i + 4] = [nx, ny, nz, 1.0]
    nrm.pixels.foreach_set(npx)
    nrm.filepath_raw = NORMAL_PNG
    nrm.file_format = "PNG"
    nrm.save()
    print("TEX_NORMAL", NORMAL_PNG, "exists", os.path.exists(NORMAL_PNG), "size", os.path.getsize(NORMAL_PNG) if os.path.exists(NORMAL_PNG) else 0)

    return BASECOLOR_PNG, NORMAL_PNG


def _make_image_pbr_material(
    name: str,
    basecolor_path: str,
    normal_path: str,
    roughness: float = 0.55,
    metallic: float = 0.02,
) -> bpy.types.Material:
    """Principled BSDF with image Base Color + Normal Map (non-color)."""
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    nodes = mat.node_tree.nodes
    links = mat.node_tree.links
    nodes.clear()

    out = nodes.new(type="ShaderNodeOutputMaterial")
    out.location = (500, 0)
    bsdf = nodes.new(type="ShaderNodeBsdfPrincipled")
    bsdf.location = (200, 0)
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])

    tex_coord = nodes.new(type="ShaderNodeTexCoord")
    tex_coord.location = (-600, 0)
    mapping = nodes.new(type="ShaderNodeMapping")
    mapping.location = (-400, 0)
    links.new(tex_coord.outputs["UV"], mapping.inputs["Vector"])

    # Base color image (sRGB)
    img_col = bpy.data.images.load(basecolor_path, check_existing=True)
    img_col.colorspace_settings.name = "sRGB"
    tex_col = nodes.new(type="ShaderNodeTexImage")
    tex_col.location = (-200, 120)
    tex_col.image = img_col
    tex_col.label = "BaseColor"
    links.new(mapping.outputs["Vector"], tex_col.inputs["Vector"])
    links.new(tex_col.outputs["Color"], bsdf.inputs["Base Color"])

    # Normal image (Non-Color) → Normal Map → BSDF Normal
    img_nrm = bpy.data.images.load(normal_path, check_existing=True)
    img_nrm.colorspace_settings.name = "Non-Color"
    tex_nrm = nodes.new(type="ShaderNodeTexImage")
    tex_nrm.location = (-200, -180)
    tex_nrm.image = img_nrm
    tex_nrm.label = "Normal"
    tex_nrm.image.colorspace_settings.name = "Non-Color"
    links.new(mapping.outputs["Vector"], tex_nrm.inputs["Vector"])

    nmap = nodes.new(type="ShaderNodeNormalMap")
    nmap.location = (0, -180)
    nmap.inputs["Strength"].default_value = 1.0
    links.new(tex_nrm.outputs["Color"], nmap.inputs["Color"])
    links.new(nmap.outputs["Normal"], bsdf.inputs["Normal"])

    return mat


def _make_simple_pbr_material(
    name: str,
    base_color: tuple[float, float, float, float],
    roughness: float = 0.85,
    metallic: float = 0.0,
) -> bpy.types.Material:
    """Scalar-only material allowed for non-interactive ground only."""
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    nodes = mat.node_tree.nodes
    links = mat.node_tree.links
    nodes.clear()
    out = nodes.new(type="ShaderNodeOutputMaterial")
    out.location = (300, 0)
    bsdf = nodes.new(type="ShaderNodeBsdfPrincipled")
    bsdf.location = (0, 0)
    bsdf.inputs["Base Color"].default_value = base_color
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    return mat


def _set_custom_props(obj: bpy.types.Object) -> None:
    obj["twinId"] = TWIN_ID
    obj["category"] = CATEGORY
    obj["zoneId"] = ZONE_ID
    try:
        obj.id_properties_ui("twinId").update(description="Digital twin stable ID")
        obj.id_properties_ui("category").update(description="Entity category")
        obj.id_properties_ui("zoneId").update(description="Campus zone id")
    except Exception as exc:  # pragma: no cover
        print("WARN id_properties_ui:", exc)


def _uv_unwrap(obj: bpy.types.Object) -> None:
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=66.0, island_margin=0.02)
    bpy.ops.object.mode_set(mode="OBJECT")


def _create_ground() -> bpy.types.Object:
    bpy.ops.mesh.primitive_plane_add(size=100.0, location=(0.0, 0.0, 0.0))
    ground = bpy.context.active_object
    ground.name = "SPIKE_Ground_100m"
    mat = _make_simple_pbr_material(
        "MAT_GROUND_SPIKE_01",
        base_color=(0.35, 0.38, 0.32, 1.0),
        roughness=0.85,
        metallic=0.0,
    )
    if ground.data.materials:
        ground.data.materials[0] = mat
    else:
        ground.data.materials.append(mat)
    return ground


def _create_test_building(basecolor_path: str, normal_path: str) -> bpy.types.Object:
    """
    Box building ~24x16x12 m with image-backed PBR on body+roof.
    Parent empty holds twinId; meshes are children for hierarchy tests.
    """
    bpy.ops.object.empty_add(type="PLAIN_AXES", location=(0.0, 0.0, 0.0))
    parent = bpy.context.active_object
    parent.name = "TEST-BLD-01"
    parent.empty_display_size = 2.0
    _set_custom_props(parent)

    mat_body = _make_image_pbr_material(
        "MAT_CONCRETE_MAPPED_01",
        basecolor_path,
        normal_path,
        roughness=0.55,
        metallic=0.02,
    )
    mat_roof = _make_image_pbr_material(
        "MAT_ROOF_MAPPED_01",
        basecolor_path,
        normal_path,
        roughness=0.35,
        metallic=0.08,
    )

    bpy.ops.mesh.primitive_cube_add(size=2.0, location=(0.0, 0.0, 6.0))
    body = bpy.context.active_object
    body.name = "TEST-BLD-01_Body"
    body.scale = (12.0, 8.0, 6.0)
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    body.data.materials.append(mat_body)
    _uv_unwrap(body)

    bpy.ops.mesh.primitive_cube_add(size=2.0, location=(0.0, 0.0, 12.4))
    roof = bpy.context.active_object
    roof.name = "TEST-BLD-01_Roof"
    roof.scale = (12.4, 8.4, 0.4)
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    roof.data.materials.append(mat_roof)
    _uv_unwrap(roof)

    body.parent = parent
    roof.parent = parent
    return parent


def _create_camera_light() -> None:
    cam_data = bpy.data.cameras.new("SpikeCamera")
    cam_obj = bpy.data.objects.new("SpikeCamera", cam_data)
    bpy.context.scene.collection.objects.link(cam_obj)
    cam_obj.location = (40.0, -55.0, 35.0)
    cam_obj.rotation_euler = (1.05, 0.0, 0.6)
    bpy.context.scene.camera = cam_obj

    light_data = bpy.data.lights.new(name="SpikeKeyLight", type="SUN")
    light_data.energy = 2.0
    light_obj = bpy.data.objects.new(name="SpikeKeyLight", object_data=light_data)
    bpy.context.scene.collection.objects.link(light_obj)
    light_obj.location = (20.0, -20.0, 50.0)
    light_obj.rotation_euler = (0.6, 0.2, 0.3)


def _export_glb() -> None:
    os.makedirs(EXPORT_DIR, exist_ok=True)
    bpy.ops.object.select_all(action="DESELECT")
    export_names = []
    for obj in bpy.data.objects:
        if obj.type in {"MESH", "EMPTY"}:
            obj.select_set(True)
            export_names.append(obj.name)
        else:
            obj.select_set(False)
    print("EXPORT_SELECT", export_names)

    kwargs = dict(
        filepath=EXPORT_GLB,
        export_format="GLB",
        use_selection=True,
        export_apply=True,
        export_texcoords=True,
        export_normals=True,
        export_tangents=True,
        export_materials="EXPORT",
        export_image_format="AUTO",
        export_cameras=False,
        export_lights=False,
        export_extras=True,
        export_yup=True,
    )
    try:
        result = bpy.ops.export_scene.gltf(**kwargs)
    except TypeError as exc:
        # RC-COORD-004: fallback MUST still request Y-up conversion — never silent omit.
        print("WARN gltf kwargs TypeError, retrying with subset (export_yup required):", exc)
        safe = {
            "filepath": EXPORT_GLB,
            "export_format": "GLB",
            "use_selection": True,
            "export_apply": True,
            "export_extras": True,
            "export_cameras": False,
            "export_lights": False,
            "export_texcoords": True,
            "export_normals": True,
            "export_materials": "EXPORT",
            "export_yup": True,
        }
        try:
            result = bpy.ops.export_scene.gltf(**safe)
        except TypeError as exc2:
            raise RuntimeError(
                "glTF export without export_yup is forbidden (RC-COORD-004 / campus Z-up → glTF Y-up). "
                "Blender exporter must accept export_yup=True. Original: %s; fallback: %s"
                % (exc, exc2)
            ) from exc2

    print("EXPORT_RESULT", result)
    print("EXPORT_YUP", True)
    print("EXPORT_PATH", EXPORT_GLB)
    print("EXPORT_EXISTS", os.path.exists(EXPORT_GLB))
    if os.path.exists(EXPORT_GLB):
        print("EXPORT_SIZE", os.path.getsize(EXPORT_GLB))


def _verify_twin_props() -> None:
    parent = bpy.data.objects.get("TEST-BLD-01")
    if parent is None:
        print("TWIN_VERIFY FAIL: object TEST-BLD-01 missing")
        return
    twin = parent.get("twinId")
    cat = parent.get("category")
    zone = parent.get("zoneId")
    print("TWIN_VERIFY object=TEST-BLD-01 twinId=%r category=%r zoneId=%r" % (twin, cat, zone))
    if twin != TWIN_ID:
        print("TWIN_VERIFY FAIL: expected twinId", TWIN_ID)
    else:
        print("TWIN_VERIFY OK")


def _save_checkpoint() -> None:
    os.makedirs(os.path.dirname(CHECKPOINT), exist_ok=True)
    bpy.ops.wm.save_as_mainfile(filepath=CHECKPOINT)
    print("CHECKPOINT", CHECKPOINT, "exists", os.path.exists(CHECKPOINT))


def _screenshot() -> None:
    os.makedirs(SCREENSHOT_DIR, exist_ok=True)
    scene = bpy.context.scene
    scene.render.engine = "BLENDER_WORKBENCH"
    scene.render.resolution_x = 1280
    scene.render.resolution_y = 720
    scene.render.filepath = SCREENSHOT
    scene.render.image_settings.file_format = "PNG"
    try:
        bpy.ops.render.render(write_still=True)
        print(
            "SCREENSHOT",
            SCREENSHOT,
            "exists",
            os.path.exists(SCREENSHOT),
            "size",
            os.path.getsize(SCREENSHOT) if os.path.exists(SCREENSHOT) else 0,
        )
    except Exception as exc:  # pragma: no cover
        print("SCREENSHOT_FAIL", exc)


def main() -> int:
    print("=== P1 compatibility spike start (image PBR) ===")
    print("Blender", bpy.app.version_string)
    _clear_scene()
    basecolor_path, normal_path = _write_deterministic_pngs()
    ground = _create_ground()
    parent = _create_test_building(basecolor_path, normal_path)
    _create_camera_light()

    objects = sorted(o.name for o in bpy.data.objects)
    print("OBJECTS", objects)
    print("MESHES", sorted(m.name for m in bpy.data.meshes))
    print("MATERIALS", sorted(m.name for m in bpy.data.materials))
    print("IMAGES", sorted(i.name for i in bpy.data.images))
    print("GROUND", ground.name)
    print("PARENT", parent.name, "children", [c.name for c in parent.children])
    print("PBR_TEXTURES", basecolor_path, normal_path)

    _verify_twin_props()
    _export_glb()
    _save_checkpoint()
    _screenshot()

    print("=== P1 compatibility spike done ===")
    if not os.path.exists(EXPORT_GLB):
        print("FATAL: raw GLB missing", EXPORT_GLB)
        return 1
    if not os.path.exists(BASECOLOR_PNG) or not os.path.exists(NORMAL_PNG):
        print("FATAL: PBR texture PNGs missing")
        return 1
    return 0


if __name__ == "__main__":
    code = main()
    if code != 0:
        sys.exit(code)
