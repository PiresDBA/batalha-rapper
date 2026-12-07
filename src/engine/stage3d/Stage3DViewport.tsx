import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { HD_CROWD_IMAGE_URL, JUDGES } from '../../data/catalog';
import { audioEngine } from '../../audio/beatEngine';
import {
  computeCameraTargetRig,
  computeJudges3DPose,
  computePerformer3DPose,
  type Judge3DPose,
  type LipSyncSample,
  type RhymeQualityMetrics,
  type StageCameraPreset,
} from '../lipSyncAndChoreography';
import {
  buildJudge3D,
  buildMCCharacter3D,
  type ArticulatedCharacterRig,
  type JudgeRig3D,
} from './characterBuilder';
import type { BattleMode, CharacterConfig, ReactionType, VenueDefinition } from '../../types/game';
import type { RhythmPose } from '../rhythmDuel';

export type DanceMoveId = 'idle' | 'toprock' | 'spin' | 'freeze' | 'slide';
export type StageVisualStyle = 'hd_illustrated' | '3d_stylized';

export interface Stage3DLiveProps {
  venue: VenueDefinition;
  player: CharacterConfig;
  rival: CharacterConfig;
  mode: BattleMode;
  stageActivity: 'battle' | 'dance' | 'verdict';
  activeSide: 'player' | 'rival';
  activeAnim: ReactionType;
  opponentAnim: ReactionType;
  cameraPreset: StageCameraPreset;
  visualStyle?: StageVisualStyle;
  lipSyncRef: React.MutableRefObject<LipSyncSample>;
  qualityRef: React.MutableRefObject<RhymeQualityMetrics>;
  crowdEnergyRef: React.MutableRefObject<number>;
  playerDanceMoveRef?: React.MutableRefObject<{ move: DanceMoveId; until: number }>;
  rivalDanceMoveRef?: React.MutableRefObject<{ move: DanceMoveId; until: number }>;
  fnfPoseRef?: React.MutableRefObject<{ pose: RhythmPose; until: number }>;
  onJudgesLiveUpdate?: (poses: Judge3DPose[]) => void;
  paused?: boolean;
}

const _camTargetPos = new THREE.Vector3();
const _camTargetLook = new THREE.Vector3();
const _camCurrentLook = new THREE.Vector3(0, 1.4, -0.4);
const _dummyObj = new THREE.Object3D();
const _scratchColor = new THREE.Color();

/**
 * Crops the packed cheering spectators & raised hands from the HD concert crowd art
 * with a soft organic feathered upper silhouette so it integrates into the 3D arena.
 */
function loadCrowdBandTexture(
  url: string,
  renderer: THREE.WebGLRenderer,
  onReady: (tex: THREE.CanvasTexture) => void
): () => void {
  let cancelled = false;
  const img = new Image();
  img.crossOrigin = 'anonymous';
  img.onload = () => {
    if (cancelled) return;
    const w = 1024;
    const h = 420;
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d')!;
    // Draw the packed crowd portion (bottom 64% of the 16:9 image)
    const srcY = Math.floor(img.height * 0.36);
    const srcH = img.height - srcY;
    ctx.drawImage(img, 0, srcY, img.width, srcH, 0, 0, w, h);

    // Organic feathered top + soft bottom fade so wings melt seamlessly into stage floor
    ctx.globalCompositeOperation = 'destination-in';
    const vGrad = ctx.createLinearGradient(0, 0, 0, h);
    vGrad.addColorStop(0, 'rgba(0,0,0,0)');
    vGrad.addColorStop(0.22, 'rgba(0,0,0,0.85)');
    vGrad.addColorStop(0.38, 'rgba(0,0,0,1)');
    vGrad.addColorStop(0.76, 'rgba(0,0,0,0.92)');
    vGrad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = vGrad;
    ctx.fillRect(0, 0, w, h);

    // Subtle horizontal edge feather so plane corners never cut harshly
    const hGrad = ctx.createLinearGradient(0, 0, w, 0);
    hGrad.addColorStop(0, 'rgba(0,0,0,0)');
    hGrad.addColorStop(0.08, 'rgba(0,0,0,1)');
    hGrad.addColorStop(0.92, 'rgba(0,0,0,1)');
    hGrad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = hGrad;
    ctx.fillRect(0, 0, w, h);

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = renderer.capabilities.getMaxAnisotropy();
    tex.needsUpdate = true;
    onReady(tex);
  };
  img.src = url;
  return () => {
    cancelled = true;
  };
}

/**
 * Generates a soft radial concert spotlight bloom texture (zero hard disc edges).
 */
function createSoftGlowTexture(hexColor: number): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const r = (hexColor >> 16) & 255;
  const g = (hexColor >> 8) & 255;
  const b = hexColor & 255;
  const grad = ctx.createRadialGradient(size / 2, size / 2, 6, size / 2, size / 2, size / 2);
  grad.addColorStop(0, `rgba(${r},${g},${b},0.65)`);
  grad.addColorStop(0.38, `rgba(${r},${g},${b},0.26)`);
  grad.addColorStop(0.72, `rgba(${r},${g},${b},0.06)`);
  grad.addColorStop(1, `rgba(${r},${g},${b},0)`);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Generates a crisp front-panel backlit LED nameplate for the 3D VIP Judges' Desk.
 */
function createJudgeDeskNameplateTexture(
  judge: (typeof JUDGES)[number],
  idx: number
): THREE.CanvasTexture {
  const w = 256;
  const h = 84;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  const accentColors = ['#E5A93B', '#DC3838', '#4EC5F1', '#D946EF'];
  const accent = accentColors[idx % accentColors.length];

  ctx.fillStyle = '#0D0E14';
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = accent;
  ctx.fillRect(0, 0, w, 6);
  ctx.fillRect(0, h - 4, w, 4);

  ctx.fillStyle = '#F5F4F1';
  ctx.font = 'bold 26px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(judge.name.toUpperCase(), w / 2, 42);

  ctx.fillStyle = accent;
  ctx.font = 'bold 14px monospace';
  ctx.fillText(`JUIZ #${idx + 1} · ${judge.focus.slice(0, 15).toUpperCase()}`, w / 2, 68);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createProceduralVenueTexture(venue: VenueDefinition): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createLinearGradient(0, 0, 0, 512);
  grad.addColorStop(0, venue.ambientTop);
  grad.addColorStop(0.62, venue.ambientBottom);
  grad.addColorStop(1, '#09090c');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 1024, 512);

  // Subtle architectural skyline & stage lights for procedural venues
  ctx.fillStyle = 'rgba(12, 14, 20, 0.85)';
  const seed = venue.id.length * 13;
  for (let i = 0; i < 24; i += 1) {
    const bw = 32 + ((i * 23 + seed) % 58);
    const bh = 80 + ((i * 67 + seed) % 210);
    const bx = i * 44 - 10;
    ctx.fillRect(bx, 370 - bh, bw, bh + 142);

    // Warm city windows
    ctx.fillStyle = i % 3 === 0 ? venue.accentColor : 'rgba(244, 232, 198, 0.5)';
    for (let wy = 390 - bh; wy < 350; wy += 20) {
      for (let wx = bx + 6; wx < bx + bw - 8; wx += 12) {
        if ((wx + wy + i) % 5 === 0) {
          ctx.fillRect(wx, wy, 5, 8);
        }
      }
    }
    ctx.fillStyle = 'rgba(12, 14, 20, 0.85)';
  }

  // Soft stage floodlight cones
  const coneGrad = ctx.createRadialGradient(512, 60, 10, 512, 260, 420);
  coneGrad.addColorStop(0, venue.spotlightColor);
  coneGrad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = coneGrad;
  ctx.fillRect(0, 0, 1024, 512);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createStageFloorTexture(baseHex: string, accentHex: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, 512, 512);

  // Concrete / timber plank subtle relief lines
  ctx.strokeStyle = 'rgba(255,255,255,0.05)';
  ctx.lineWidth = 2;
  for (let i = 0; i < 512; i += 32) {
    ctx.beginPath();
    ctx.moveTo(0, i);
    ctx.lineTo(512, i);
    ctx.stroke();
  }

  // Cypher arena circle marking
  ctx.strokeStyle = accentHex;
  ctx.globalAlpha = 0.25;
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.arc(256, 256, 175, 0, Math.PI * 2);
  ctx.stroke();
  ctx.globalAlpha = 1;

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

export function Stage3DViewport(props: Stage3DLiveProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const propsRef = useRef(props);
  propsRef.current = props;

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    // Detect software WebGL (SwiftShader / llvmpipe / WARP) strictly for rendering cost
    const isSoftwareGl = (() => {
      const probeCanvas = document.createElement('canvas');
      const gl = probeCanvas.getContext('webgl2');
      if (!gl) return true;
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
      const gpu = String(gl.getParameter(param));
      gl.getExtension('WEBGL_lose_context')?.loseContext();
      return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
    })();

    const width = Math.max(320, container.clientWidth);
    const height = Math.max(240, container.clientHeight);

    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      powerPreference: 'high-performance',
    });
    renderer.setSize(width, height);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const initialVenue = propsRef.current.venue;
    scene.background = new THREE.Color(initialVenue.ambientTop);
    scene.fog = new THREE.FogExp2(initialVenue.ambientTop, 0.045);

    // Mandatory studio environment map for metallic mics, gold chains, trusses
    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const envTarget = pmremGenerator.fromScene(new RoomEnvironment(), 0.04);
    scene.environment = envTarget.texture;
    pmremGenerator.dispose();

    const camera = new THREE.PerspectiveCamera(42, width / height, 0.1, 100);
    camera.position.set(0, 2.55, 7.6);
    camera.lookAt(0, 1.35, -0.4);

    // 3-Point Warm/Cool Lighting Rig
    const hemiLight = new THREE.HemisphereLight(0x9fb8e0, 0x261d17, 0.95);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xffdfb0, 1.9);
    keyLight.position.set(4, 9, 6);
    keyLight.castShadow = !isSoftwareGl;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.left = -7;
    keyLight.shadow.camera.right = 7;
    keyLight.shadow.camera.top = 7;
    keyLight.shadow.camera.bottom = -7;
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.02;
    scene.add(keyLight);

    // Dynamic MC Stage Spotlights (unshadowed PointLights within budget <= 4)
    const playerSpot = new THREE.PointLight(0xe5a93b, 3.6, 11, 1.6);
    playerSpot.position.set(-1.6, 3.4, 1.4);
    scene.add(playerSpot);

    const rivalSpot = new THREE.PointLight(0xdc3838, 3.2, 11, 1.6);
    rivalSpot.position.set(1.6, 3.4, 1.4);
    scene.add(rivalSpot);

    const judgesLight = new THREE.PointLight(0xffe6ba, 4.4, 12, 1.5);
    judgesLight.position.set(0, 3.15, -1.25);
    scene.add(judgesLight);

    // Crisp Rear Stage Rim Backlight to carve razor-sharp silhouettes on MCs, Judges & Crowd
    const rimBackLight = new THREE.DirectionalLight(0xffcf7d, 1.35);
    rimBackLight.position.set(0, 5.2, -6.5);
    scene.add(rimBackLight);

    const disposables: Array<{ dispose: () => void }> = [envTarget];

    // 1. Extended Ground Plane + Elevated 3D Stage Platform
    const groundGeo = new THREE.PlaneGeometry(42, 42);
    const groundMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(initialVenue.ambientBottom),
      roughness: 0.92,
      metalness: 0.05,
    });
    const ground = new THREE.Mesh(groundGeo, groundMat);
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -0.32;
    ground.receiveShadow = true;
    scene.add(ground);
    disposables.push(groundGeo, groundMat);

    const floorTex = createStageFloorTexture(initialVenue.stageFloorColor, initialVenue.accentColor);
    floorTex.anisotropy = renderer.capabilities.getMaxAnisotropy();
    const deckGeo = new THREE.CylinderGeometry(4.4, 4.7, 0.32, 32);
    const deckMat = new THREE.MeshStandardMaterial({
      map: floorTex,
      color: 0xffffff,
      roughness: 0.72,
      metalness: 0.14,
    });
    const stageDeck = new THREE.Mesh(deckGeo, deckMat);
    stageDeck.position.set(0, -0.16, -0.35);
    stageDeck.receiveShadow = true;
    scene.add(stageDeck);

    // Rim LED ring around stage deck
    const rimGeo = new THREE.TorusGeometry(4.42, 0.045, 8, 48);
    const rimMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(initialVenue.accentColor),
      emissive: new THREE.Color(initialVenue.accentColor),
      emissiveIntensity: 0.75,
      roughness: 0.25,
      metalness: 0.6,
    });
    const stageRim = new THREE.Mesh(rimGeo, rimMat);
    stageRim.rotation.x = Math.PI / 2;
    stageRim.position.set(0, 0.005, -0.35);
    scene.add(stageRim);
    disposables.push(floorTex, deckGeo, deckMat, rimGeo, rimMat);

    // 2. Curved Panoramic Venue Backdrop (loads high-res generated image or procedural skyline)
    const backdropGeo = new THREE.CylinderGeometry(11.5, 11.5, 7.6, 36, 1, true, Math.PI * 0.66, Math.PI * 0.68);
    const procBackdropTex = createProceduralVenueTexture(initialVenue);
    procBackdropTex.anisotropy = renderer.capabilities.getMaxAnisotropy();
    const backdropMat = new THREE.MeshBasicMaterial({
      map: procBackdropTex,
      side: THREE.BackSide,
    });
    const backdropMesh = new THREE.Mesh(backdropGeo, backdropMat);
    backdropMesh.position.set(0, 2.75, 2.8);
    scene.add(backdropMesh);
    disposables.push(backdropGeo, procBackdropTex, backdropMat);

    let loadedVenueTex: THREE.Texture | null = null;
    if (initialVenue.imageUrl) {
      const loader = new THREE.TextureLoader();
      loader.load(
        initialVenue.imageUrl,
        (tex) => {
          tex.colorSpace = THREE.SRGBColorSpace;
          tex.anisotropy = renderer.capabilities.getMaxAnisotropy();
          loadedVenueTex = tex;
          backdropMat.map = tex;
          backdropMat.color.setHex(0xd2d2da);
          backdropMat.needsUpdate = true;
        },
        undefined,
        () => {
          // Keep procedural venue texture cleanly if image fails
        }
      );
    }

    // 3. Dual Stacked 3D Sound System Subwoofers (Cones physically pump to BPM!)
    const speakerBoxGeo = new THREE.BoxGeometry(0.92, 1.35, 0.75);
    const speakerMat = new THREE.MeshStandardMaterial({ color: 0x16171d, roughness: 0.78, metalness: 0.2 });
    const coneGeo = new THREE.CylinderGeometry(0.28, 0.14, 0.08, 16);
    const coneMat = new THREE.MeshStandardMaterial({ color: 0x2a2c36, roughness: 0.4, metalness: 0.45 });
    const coneRingMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(initialVenue.accentColor),
      emissive: new THREE.Color(initialVenue.accentColor),
      emissiveIntensity: 0.35,
      roughness: 0.3,
      metalness: 0.7,
    });
    const wooferCones: THREE.Mesh[] = [];
    [-3.45, 3.45].forEach((sx) => {
      const stack = new THREE.Group();
      stack.position.set(sx, 0, -1.55);
      stack.rotation.y = sx < 0 ? 0.38 : -0.38;

      const cab = new THREE.Mesh(speakerBoxGeo, speakerMat);
      cab.position.y = 0.675;
      cab.castShadow = !isSoftwareGl;
      stack.add(cab);

      [0.42, 0.96].forEach((cy) => {
        const cone = new THREE.Mesh(coneGeo, coneMat);
        cone.rotation.x = Math.PI / 2;
        cone.position.set(0, cy, 0.38);
        stack.add(cone);
        wooferCones.push(cone);

        const trim = new THREE.Mesh(new THREE.TorusGeometry(0.28, 0.022, 8, 20), coneRingMat);
        trim.position.set(0, cy, 0.39);
        stack.add(trim);
      });
      scene.add(stack);
    });
    disposables.push(speakerBoxGeo, speakerMat, coneGeo, coneMat, coneRingMat);

    // 4. Overhead Stage Lighting Truss Frame
    const trussMat = new THREE.MeshStandardMaterial({ color: 0x262832, metalness: 0.82, roughness: 0.28 });
    const pillarGeo = new THREE.CylinderGeometry(0.06, 0.06, 4.4, 8);
    const beamGeo = new THREE.CylinderGeometry(0.055, 0.055, 7.6, 8);
    const pillarL = new THREE.Mesh(pillarGeo, trussMat);
    pillarL.position.set(-3.7, 2.2, -2.5);
    const pillarR = new THREE.Mesh(pillarGeo, trussMat);
    pillarR.position.set(3.7, 2.2, -2.5);
    const topBeam = new THREE.Mesh(beamGeo, trussMat);
    topBeam.rotation.z = Math.PI / 2;
    topBeam.position.set(0, 4.35, -2.5);
    scene.add(pillarL, pillarR, topBeam);
    disposables.push(trussMat, pillarGeo, beamGeo);

    // 5. 4 Sculpted Volumetric 3D Judges + Illuminated VIP Judges Desk (ALWAYS 3D — zero flat 2D planes!)
    const deskGroup = new THREE.Group();
    deskGroup.position.set(0, 0.08, -2.28);
    const deskBodyGeo = new THREE.BoxGeometry(4.2, 0.94, 0.72);
    const deskBodyMat = new THREE.MeshStandardMaterial({ color: 0x161720, roughness: 0.44, metalness: 0.42 });
    const deskTopGeo = new THREE.BoxGeometry(4.36, 0.09, 0.86);
    const deskTopMat = new THREE.MeshStandardMaterial({ color: 0x262328, roughness: 0.22, metalness: 0.58 });
    const deskTrimGeo = new THREE.BoxGeometry(4.32, 0.045, 0.05);
    const deskTrimMat = new THREE.MeshStandardMaterial({
      color: 0xe5a93b,
      emissive: 0xe5a93b,
      emissiveIntensity: 0.6,
      roughness: 0.25,
      metalness: 0.75,
    });
    const deskBody = new THREE.Mesh(deskBodyGeo, deskBodyMat);
    deskBody.position.y = 0.47;
    const deskTop = new THREE.Mesh(deskTopGeo, deskTopMat);
    deskTop.position.y = 0.97;
    const deskTopTrim = new THREE.Mesh(deskTrimGeo, deskTrimMat);
    deskTopTrim.position.set(0, 0.96, 0.42);
    const deskBaseTrim = new THREE.Mesh(deskTrimGeo, deskTrimMat);
    deskBaseTrim.position.set(0, 0.08, 0.37);
    deskGroup.add(deskBody, deskTop, deskTopTrim, deskBaseTrim);
    scene.add(deskGroup);
    disposables.push(deskBodyGeo, deskBodyMat, deskTopGeo, deskTopMat, deskTrimGeo, deskTrimMat);

    const judgeRigs: JudgeRig3D[] = [];
    const judgeStripGeo = new THREE.BoxGeometry(0.76, 0.06, 0.05);
    const nameplateGeo = new THREE.BoxGeometry(0.84, 0.28, 0.035);
    const micBaseGeo = new THREE.CylinderGeometry(0.05, 0.065, 0.03, 12);
    const micStemGeo = new THREE.CylinderGeometry(0.008, 0.01, 0.26, 8);
    const micHeadGeo = new THREE.SphereGeometry(0.026, 10, 8);
    const micMetalMat = new THREE.MeshStandardMaterial({ color: 0x242732, roughness: 0.28, metalness: 0.85 });
    const micFoamMat = new THREE.MeshStandardMaterial({ color: 0x101116, roughness: 0.85, metalness: 0.05 });
    disposables.push(judgeStripGeo, nameplateGeo, micBaseGeo, micStemGeo, micHeadGeo, micMetalMat, micFoamMat);

    JUDGES.forEach((jDef, idx) => {
      const rig = buildJudge3D(jDef, idx);
      // Centered cleanly in the open VIP window between Player & Rival MCs
      const jx = -1.38 + idx * 0.92;
      rig.root.position.set(jx, 0.14, -2.62);
      rig.root.scale.setScalar(1.12);
      scene.add(rig.root);
      judgeRigs.push(rig);

      // 3D Desk Gooseneck Broadcast Mic in front of each judge
      const micGroup = new THREE.Group();
      micGroup.position.set(jx + 0.14, 1.02, -0.05);
      const micBase = new THREE.Mesh(micBaseGeo, micMetalMat);
      const micStem = new THREE.Mesh(micStemGeo, micMetalMat);
      micStem.position.set(0, 0.12, -0.04);
      micStem.rotation.x = -0.35;
      const micHead = new THREE.Mesh(micHeadGeo, micFoamMat);
      micHead.position.set(0, 0.24, -0.09);
      micGroup.add(micBase, micStem, micHead);
      deskGroup.add(micGroup);

      // Crisp 3D Backlit Judge Nameplate mounted on the front face of the VIP Desk
      const npTex = createJudgeDeskNameplateTexture(jDef, idx);
      const npMat = new THREE.MeshStandardMaterial({
        map: npTex,
        emissiveMap: npTex,
        emissive: 0xffffff,
        emissiveIntensity: 0.45,
        roughness: 0.35,
        metalness: 0.2,
      });
      const npMesh = new THREE.Mesh(nameplateGeo, npMat);
      npMesh.position.set(jx, 0.56, 0.37);
      deskGroup.add(npMesh);
      disposables.push(npTex, npMat);

      // Glowing per-judge score/reaction LED bar under each nameplate
      const strip = new THREE.Mesh(judgeStripGeo, rig.deskLightMat);
      strip.position.set(jx, 0.34, 0.375);
      deskGroup.add(strip);
    });

    // 6. Full-Body Articulated 2.5D/3D Skeletal Performers (Zero Static 2D Cutouts!)
    //    Scaled for hero stage presence with 16-Bar 3D Floor Equalizer Rings & Spotlight Aura!
    const playerRig: ArticulatedCharacterRig = buildMCCharacter3D(propsRef.current.player, true);
    playerRig.root.position.set(-1.82, 0, 0.34);
    playerRig.root.rotation.y = 0.42;
    playerRig.root.scale.setScalar(1.22);
    scene.add(playerRig.root);

    const rivalRig: ArticulatedCharacterRig = buildMCCharacter3D(propsRef.current.rival, false);
    rivalRig.root.position.set(1.82, 0, 0.34);
    rivalRig.root.rotation.y = -0.42;
    rivalRig.root.scale.setScalar(1.22);
    scene.add(rivalRig.root);

    const buildStageAura = (baseX: number, accentHex: number) => {
      const group = new THREE.Group();
      group.position.set(baseX, 0, 0.34);

      const haloTex = createSoftGlowTexture(accentHex);
      const haloGeo = new THREE.PlaneGeometry(3.0, 3.0);
      const haloMat = new THREE.MeshBasicMaterial({
        map: haloTex,
        transparent: true,
        opacity: 0.48,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const haloMesh = new THREE.Mesh(haloGeo, haloMat);
      haloMesh.position.set(0, 1.45, -0.35);
      group.add(haloMesh);

      const eqRingGroup = new THREE.Group();
      const eqBarGeo = new THREE.BoxGeometry(0.082, 0.24, 0.048);
      const eqBarMat = new THREE.MeshBasicMaterial({
        color: accentHex,
        transparent: true,
        opacity: 0.85,
      });
      const eqBars: THREE.Mesh[] = [];
      for (let b = 0; b < 16; b += 1) {
        const ang = (b / 16) * Math.PI * 2;
        const bar = new THREE.Mesh(eqBarGeo, eqBarMat);
        bar.position.set(Math.cos(ang) * 0.86, 0.05, Math.sin(ang) * 0.58);
        bar.rotation.y = -ang;
        eqRingGroup.add(bar);
        eqBars.push(bar);
      }
      group.add(eqRingGroup);
      scene.add(group);
      disposables.push(haloTex, haloGeo, haloMat, eqBarGeo, eqBarMat);

      return { group, haloMesh, haloMat, eqBars };
    };

    const playerAura = buildStageAura(-1.82, 0xe5a93b);
    const rivalAura = buildStageAura(1.82, 0xdc3838);

    // 7. HD Multi-Layer Animated Amphitheater Crowd (100+ real illustrated cheering fans
    //    surging on 3 curved 3D wings + subtle glowing concert smartphone sparks!)
    const crowdWingGeo = new THREE.CylinderGeometry(5.1, 5.1, 2.45, 24, 1, true, 0, Math.PI * 0.44);
    const crowdMat = new THREE.MeshBasicMaterial({
      color: 0xe6e1d8,
      transparent: true,
      opacity: 0.96,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const crowdWingLeft = new THREE.Mesh(crowdWingGeo, crowdMat);
    crowdWingLeft.position.set(-1.35, 0.72, -0.45);
    crowdWingLeft.rotation.y = Math.PI * 0.42;

    const crowdWingRight = new THREE.Mesh(crowdWingGeo, crowdMat);
    crowdWingRight.position.set(1.35, 0.72, -0.45);
    crowdWingRight.rotation.y = -Math.PI * 0.86;

    const crowdFrontLeftGeo = new THREE.PlaneGeometry(4.1, 1.9);
    const crowdFrontLeft = new THREE.Mesh(crowdFrontLeftGeo, crowdMat);
    crowdFrontLeft.position.set(-3.95, 0.28, 1.35);
    crowdFrontLeft.rotation.y = 0.46;

    const crowdFrontRight = new THREE.Mesh(crowdFrontLeftGeo, crowdMat);
    crowdFrontRight.position.set(3.95, 0.28, 1.35);
    crowdFrontRight.rotation.y = -0.46;

    scene.add(crowdWingLeft, crowdWingRight, crowdFrontLeft, crowdFrontRight);
    disposables.push(crowdWingGeo, crowdFrontLeftGeo, crowdMat);

    let loadedCrowdTex: THREE.CanvasTexture | null = null;
    const cancelCrowdLoad = loadCrowdBandTexture(HD_CROWD_IMAGE_URL, renderer, (tex) => {
      loadedCrowdTex = tex;
      crowdMat.map = tex;
      crowdMat.needsUpdate = true;
    });

    // 32 Subtle Floating 3D Glowing Concert Smartphone Lights rising above the crowd
    const PHONE_COUNT = 32;
    const crowdPhoneGeo = new THREE.BoxGeometry(0.042, 0.068, 0.015);
    const crowdPhoneMat = new THREE.MeshBasicMaterial({ color: 0xffeec2 });
    const crowdPhoneInst = new THREE.InstancedMesh(crowdPhoneGeo, crowdPhoneMat, PHONE_COUNT);
    crowdPhoneInst.frustumCulled = false;

    const phoneLayout: Array<{ x: number; z: number; yBase: number; phase: number; yaw: number }> = [];
    for (let i = 0; i < PHONE_COUNT; i += 1) {
      const isRight = i >= PHONE_COUNT / 2;
      const slot = (i % (PHONE_COUNT / 2)) / (PHONE_COUNT / 2 - 1);
      const ang = isRight
        ? -Math.PI * 0.26 + slot * Math.PI * 0.52
        : Math.PI * 1.26 - slot * Math.PI * 0.52;
      const r = 4.75 + (i % 3) * 0.4;
      const x = Math.cos(ang) * r;
      const z = Math.sin(ang) * r * 0.72 - 0.35;
      const yBase = 1.05 + (i % 3) * 0.2;
      phoneLayout.push({ x, z, yBase, phase: i * 0.65, yaw: Math.atan2(-x, -z) });
      _scratchColor.setHex(i % 5 === 0 ? 0x64e0ff : i % 5 === 2 ? 0xffb36b : 0xffe58f);
      crowdPhoneInst.setColorAt(i, _scratchColor);
    }
    if (crowdPhoneInst.instanceColor) crowdPhoneInst.instanceColor.needsUpdate = true;
    scene.add(crowdPhoneInst);
    disposables.push(crowdPhoneGeo, crowdPhoneMat);

    // Pre-warm shaders on GPU devices only
    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    // Resize observer
    const resizeObserver = new ResizeObserver(() => {
      if (!container) return;
      const w = Math.max(320, container.clientWidth);
      const h = Math.max(240, container.clientHeight);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    });
    resizeObserver.observe(container);

    const onContextLost = (e: Event) => {
      e.preventDefault();
    };
    renderer.domElement.addEventListener('webglcontextlost', onContextLost, false);

    // Smooth animation state
    let disposed = false;
    let frameId = 0;
    let lastTime = performance.now();
    let elapsed = 0;
    let lastJudgeHudEmit = 0;
    let hitTrauma = 0;

    function afterDraw(cb: () => void) {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (disposed) {
          if (sync) gl.deleteSync(sync);
          return;
        }
        const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    }

    function applyDanceOverlay(
      rig: ArticulatedCharacterRig,
      move: DanceMoveId,
      t: number,
      beatPulse: number,
      baseX: number,
      baseYaw: number,
      dt: number
    ) {
      const k = 10;
      if (move === 'spin') {
        rig.root.rotation.y += dt * 11.5;
        rig.bodyPivot.position.y = THREE.MathUtils.damp(rig.bodyPivot.position.y, 0.24 + beatPulse * 0.14, k, dt);
        rig.leftArmPivot.rotation.z = THREE.MathUtils.damp(rig.leftArmPivot.rotation.z, 1.35, k, dt);
        rig.rightArmPivot.rotation.z = THREE.MathUtils.damp(rig.rightArmPivot.rotation.z, -1.35, k, dt);
        rig.leftForearmPivot.rotation.x = THREE.MathUtils.damp(rig.leftForearmPivot.rotation.x, -0.5, k, dt);
        rig.rightForearmPivot.rotation.x = THREE.MathUtils.damp(rig.rightForearmPivot.rotation.x, -0.5, k, dt);
        rig.torsoGroup.rotation.x = THREE.MathUtils.damp(rig.torsoGroup.rotation.x, 0.16, k, dt);
        rig.leftLeg.rotation.x = THREE.MathUtils.damp(rig.leftLeg.rotation.x, 0.28, k, dt);
        rig.rightLeg.rotation.x = THREE.MathUtils.damp(rig.rightLeg.rotation.x, -0.28, k, dt);
      } else if (move === 'freeze') {
        rig.root.rotation.y = THREE.MathUtils.damp(rig.root.rotation.y, baseYaw + 0.65, k, dt);
        rig.bodyPivot.position.y = THREE.MathUtils.damp(rig.bodyPivot.position.y, -0.14, k, dt);
        rig.torsoGroup.rotation.z = THREE.MathUtils.damp(rig.torsoGroup.rotation.z, 0.42, k, dt);
        rig.leftArmPivot.rotation.x = THREE.MathUtils.damp(rig.leftArmPivot.rotation.x, -2.0, k, dt);
        rig.leftForearmPivot.rotation.x = THREE.MathUtils.damp(rig.leftForearmPivot.rotation.x, -0.35, k, dt);
        rig.rightArmPivot.rotation.x = THREE.MathUtils.damp(rig.rightArmPivot.rotation.x, -0.55, k, dt);
        rig.rightForearmPivot.rotation.x = THREE.MathUtils.damp(rig.rightForearmPivot.rotation.x, -1.2, k, dt);
        rig.leftLeg.rotation.x = THREE.MathUtils.damp(rig.leftLeg.rotation.x, -0.32, k, dt);
        rig.rightLeg.rotation.x = THREE.MathUtils.damp(rig.rightLeg.rotation.x, 0.38, k, dt);
      } else if (move === 'slide') {
        const slideOffset = Math.sin(t * 5.2) * 0.58;
        rig.root.position.x = THREE.MathUtils.damp(rig.root.position.x, baseX + slideOffset, k, dt);
        rig.root.rotation.y = THREE.MathUtils.damp(rig.root.rotation.y, baseYaw, k, dt);
        rig.torsoGroup.rotation.z = THREE.MathUtils.damp(rig.torsoGroup.rotation.z, -slideOffset * 0.35, k, dt);
        rig.leftArmPivot.rotation.x = THREE.MathUtils.damp(rig.leftArmPivot.rotation.x, -1.0 + Math.sin(t * 8) * 0.35, k, dt);
        rig.rightArmPivot.rotation.x = THREE.MathUtils.damp(rig.rightArmPivot.rotation.x, -0.85 - Math.sin(t * 8) * 0.35, k, dt);
        rig.leftForearmPivot.rotation.x = THREE.MathUtils.damp(rig.leftForearmPivot.rotation.x, -0.95, k, dt);
        rig.rightForearmPivot.rotation.x = THREE.MathUtils.damp(rig.rightForearmPivot.rotation.x, -0.95, k, dt);
        rig.leftLeg.rotation.x = THREE.MathUtils.damp(rig.leftLeg.rotation.x, Math.sin(t * 6) * 0.38, k, dt);
        rig.rightLeg.rotation.x = THREE.MathUtils.damp(rig.rightLeg.rotation.x, -Math.sin(t * 6) * 0.38, k, dt);
      } else if (move === 'toprock') {
        rig.root.position.x = THREE.MathUtils.damp(rig.root.position.x, baseX + Math.sin(t * 6.4) * 0.32, k, dt);
        rig.root.rotation.y = THREE.MathUtils.damp(rig.root.rotation.y, baseYaw + Math.sin(t * 3.2) * 0.38, k, dt);
        rig.bodyPivot.position.y = THREE.MathUtils.damp(rig.bodyPivot.position.y, Math.abs(Math.sin(t * 6.4)) * 0.22, k, dt);
        rig.torsoGroup.rotation.z = THREE.MathUtils.damp(rig.torsoGroup.rotation.z, Math.sin(t * 6.4) * 0.2, k, dt);
        rig.leftArmPivot.rotation.x = THREE.MathUtils.damp(rig.leftArmPivot.rotation.x, -1.25 + Math.cos(t * 6.4) * 0.55, k, dt);
        rig.rightArmPivot.rotation.x = THREE.MathUtils.damp(rig.rightArmPivot.rotation.x, -1.15 - Math.cos(t * 6.4) * 0.55, k, dt);
        rig.leftForearmPivot.rotation.x = THREE.MathUtils.damp(rig.leftForearmPivot.rotation.x, -0.75 + Math.sin(t * 6.4) * 0.4, k, dt);
        rig.rightForearmPivot.rotation.x = THREE.MathUtils.damp(rig.rightForearmPivot.rotation.x, -0.75 - Math.sin(t * 6.4) * 0.4, k, dt);
        rig.leftLeg.rotation.x = THREE.MathUtils.damp(rig.leftLeg.rotation.x, Math.sin(t * 6.4) * 0.42, k, dt);
        rig.rightLeg.rotation.x = THREE.MathUtils.damp(rig.rightLeg.rotation.x, -Math.sin(t * 6.4) * 0.42, k, dt);
      } else {
        // Rhythmic dance groove idle
        rig.root.position.x = THREE.MathUtils.damp(rig.root.position.x, baseX, 6, dt);
        rig.root.rotation.y = THREE.MathUtils.damp(rig.root.rotation.y, baseYaw + Math.sin(t * 2.4) * 0.2, 6, dt);
        rig.bodyPivot.position.y = THREE.MathUtils.damp(rig.bodyPivot.position.y, beatPulse * 0.16, 10, dt);
        rig.torsoGroup.rotation.z = THREE.MathUtils.damp(rig.torsoGroup.rotation.z, Math.sin(t * 3.5) * 0.1, 8, dt);
        rig.leftArmPivot.rotation.z = THREE.MathUtils.damp(rig.leftArmPivot.rotation.z, 0.22, 8, dt);
        rig.rightArmPivot.rotation.z = THREE.MathUtils.damp(rig.rightArmPivot.rotation.z, -0.22, 8, dt);
        rig.leftArmPivot.rotation.x = THREE.MathUtils.damp(rig.leftArmPivot.rotation.x, -0.7 + beatPulse * 0.35, 10, dt);
        rig.rightArmPivot.rotation.x = THREE.MathUtils.damp(rig.rightArmPivot.rotation.x, -0.65 - beatPulse * 0.35, 10, dt);
        rig.leftForearmPivot.rotation.x = THREE.MathUtils.damp(rig.leftForearmPivot.rotation.x, -0.85, 10, dt);
        rig.rightForearmPivot.rotation.x = THREE.MathUtils.damp(rig.rightForearmPivot.rotation.x, -0.85, 10, dt);
        rig.leftLeg.rotation.x = THREE.MathUtils.damp(rig.leftLeg.rotation.x, Math.sin(t * 4.2) * 0.18, 10, dt);
        rig.rightLeg.rotation.x = THREE.MathUtils.damp(rig.rightLeg.rotation.x, -Math.sin(t * 4.2) * 0.18, 10, dt);
      }
    }

    function applyPerformerRig(
      rig: ArticulatedCharacterRig,
      pose: ReturnType<typeof computePerformer3DPose>,
      lip: LipSyncSample | null,
      baseX: number,
      baseYaw: number,
      isLeft: boolean,
      isActive: boolean,
      beatPulse: number,
      fnfPose: RhythmPose,
      dt: number
    ) {
      const k = 12;
      const recoilDir = isLeft ? -1 : 1;
      const stepForward = isActive ? (isLeft ? 0.22 : -0.22) : 0;
      const fnfX = fnfPose === 'left' ? -0.28 : fnfPose === 'right' ? 0.28 : 0;
      const fnfY = fnfPose === 'up' ? 0.22 : fnfPose === 'down' ? -0.18 : 0;
      const fnfRoll = fnfPose === 'left' ? 0.22 : fnfPose === 'right' ? -0.22 : 0;

      rig.root.position.x = THREE.MathUtils.damp(
        rig.root.position.x,
        baseX + stepForward + recoilDir * pose.hitRecoil + fnfX,
        k,
        dt
      );
      rig.root.position.z = THREE.MathUtils.damp(
        rig.root.position.z,
        isActive ? 0.56 + (lip?.isPunchlinePeak ? 0.16 : 0) : 0.24,
        9,
        dt
      );
      rig.root.rotation.y = THREE.MathUtils.damp(
        rig.root.rotation.y,
        baseYaw + (isActive ? Math.sin(elapsed * 2.2) * 0.12 : 0),
        k,
        dt
      );
      rig.bodyPivot.position.y = THREE.MathUtils.damp(
        rig.bodyPivot.position.y,
        Math.max(-0.2, pose.rootY - pose.kneeBend * 0.22 + beatPulse * (isActive ? 0.09 : 0.04) + fnfY),
        k,
        dt
      );

      // Expressive torso sway & hip-hop groove
      const hipRoll = isActive
        ? Math.sin(elapsed * 4.4 + (isLeft ? 0 : 1.5)) * 0.09 + fnfRoll
        : Math.sin(elapsed * 2.1 + (isLeft ? 0 : 1.2)) * 0.035;
      rig.torsoGroup.rotation.x = THREE.MathUtils.damp(rig.torsoGroup.rotation.x, pose.torsoPitch, k, dt);
      rig.torsoGroup.rotation.y = THREE.MathUtils.damp(rig.torsoGroup.rotation.y, pose.torsoYaw, k, dt);
      rig.torsoGroup.rotation.z = THREE.MathUtils.damp(rig.torsoGroup.rotation.z, hipRoll, k, dt);

      // Rhythmic head-nod locked to beat + opponent gaze
      const headNod = beatPulse * (isActive ? 0.18 : 0.09);
      rig.headGroup.rotation.x = THREE.MathUtils.damp(rig.headGroup.rotation.x, pose.headPitch + headNod, 14, dt);
      rig.headGroup.rotation.y = THREE.MathUtils.damp(rig.headGroup.rotation.y, pose.headYaw, 12, dt);

      // RIGHT ARM + ELBOW: Holds microphone right near mouth when rapping, lowers/sways when listening!
      const micUpperPitch = isActive
        ? -(0.45 + pose.micArmPitch * 0.45 + (fnfPose === 'up' ? 0.45 : 0))
        : -(0.18 + beatPulse * 0.08);
      const micElbowBend = isActive
        ? -(1.15 + (lip ? lip.jawOpen * 0.22 : 0) + (lip?.isPunchlinePeak ? 0.25 : 0))
        : -0.58;
      rig.rightArmPivot.rotation.x = THREE.MathUtils.damp(rig.rightArmPivot.rotation.x, micUpperPitch, k, dt);
      rig.rightArmPivot.rotation.y = THREE.MathUtils.damp(rig.rightArmPivot.rotation.y, pose.micArmYaw, k, dt);
      rig.rightArmPivot.rotation.z = THREE.MathUtils.damp(rig.rightArmPivot.rotation.z, isActive ? -0.22 : -0.12, k, dt);
      rig.rightForearmPivot.rotation.x = THREE.MathUtils.damp(rig.rightForearmPivot.rotation.x, micElbowBend, 14, dt);
      rig.rightForearmPivot.rotation.z = THREE.MathUtils.damp(rig.rightForearmPivot.rotation.z, isActive ? 0.34 : 0.08, 12, dt);

      // LEFT ARM + ELBOW: Dynamic hip-hop hand-chop, pointing at rival, or skeptical arms-crossed pose!
      const chopWave = Math.sin(elapsed * 7.2 + (isLeft ? 0 : 1.7));
      const freeUpperPitch = isActive
        ? -(0.55 + pose.freeArmPitch * 0.5 + chopWave * 0.28 + (lip?.isPunchlinePeak ? 0.45 : 0))
        : pose.hitRecoil > 0.08
        ? -0.95
        : -0.22;
      const freeElbowBend = isActive
        ? lip?.isPunchlinePeak
          ? -0.22 // Extends straight forward pointing at opponent on punchline!
          : -(0.85 + chopWave * 0.32)
        : -1.15; // Skeptical forearm folded across chest while listening!
      rig.leftArmPivot.rotation.x = THREE.MathUtils.damp(rig.leftArmPivot.rotation.x, freeUpperPitch, k, dt);
      rig.leftArmPivot.rotation.y = THREE.MathUtils.damp(rig.leftArmPivot.rotation.y, pose.freeArmYaw, k, dt);
      rig.leftArmPivot.rotation.z = THREE.MathUtils.damp(
        rig.leftArmPivot.rotation.z,
        isActive ? 0.28 + Math.abs(chopWave) * 0.16 : 0.14,
        k,
        dt
      );
      rig.leftForearmPivot.rotation.x = THREE.MathUtils.damp(rig.leftForearmPivot.rotation.x, freeElbowBend, 14, dt);
      rig.leftForearmPivot.rotation.z = THREE.MathUtils.damp(
        rig.leftForearmPivot.rotation.z,
        isActive ? -0.18 : -0.58,
        12,
        dt
      );

      // Grounded hip-hop leg stance & beat foot-step groove
      const legStride = isActive ? Math.sin(elapsed * 4.4) * 0.18 + (lip?.isPunchlinePeak ? 0.22 : 0) : 0.05;
      rig.leftLeg.rotation.x = THREE.MathUtils.damp(rig.leftLeg.rotation.x, legStride + pose.kneeBend * 0.25, 11, dt);
      rig.rightLeg.rotation.x = THREE.MathUtils.damp(rig.rightLeg.rotation.x, -legStride + pose.kneeBend * 0.25, 11, dt);

      // Real-time Phoneme + Audio Lip-Sync on 3D Jaw, Mouth Cavity & Brows
      const targetJawOpen = lip ? lip.jawOpen : 0.04;
      const targetWidth = lip ? lip.mouthWidth : 1.0;
      const jawDropY = -0.105 - targetJawOpen * 0.048;
      rig.jawGroup.position.y = THREE.MathUtils.damp(rig.jawGroup.position.y, jawDropY, 22, dt);
      rig.jawGroup.rotation.x = THREE.MathUtils.damp(rig.jawGroup.rotation.x, targetJawOpen * 0.42, 22, dt);
      rig.jawGroup.scale.x = THREE.MathUtils.damp(rig.jawGroup.scale.x, targetWidth, 18, dt);
      rig.upperLip.scale.x = THREE.MathUtils.damp(rig.upperLip.scale.x, targetWidth, 18, dt);
      rig.mouthInner.scale.y = THREE.MathUtils.damp(rig.mouthInner.scale.y, Math.max(0.12, targetJawOpen * 1.2), 22, dt);
      rig.mouthInner.scale.x = THREE.MathUtils.damp(rig.mouthInner.scale.x, targetWidth * 0.95, 18, dt);

      // Expressive eyebrows react to punchline intensity or shock
      const browTilt = lip?.isPunchlinePeak ? 0.26 : pose.hitRecoil > 0.1 ? -0.28 : 0.05;
      rig.leftBrow.rotation.z = THREE.MathUtils.damp(rig.leftBrow.rotation.z, -browTilt, 12, dt);
      rig.rightBrow.rotation.z = THREE.MathUtils.damp(rig.rightBrow.rotation.z, browTilt, 12, dt);

      // Species-specific secondary animations (wagging fox/wolf tail, twitching ears/antennae, robot EQ mouth!)
      if (rig.tailPivot) {
        rig.tailPivot.rotation.y = Math.sin(elapsed * 5.6 + (isLeft ? 0 : 1.5)) * (0.3 + (lip ? 0.28 : 0));
      }
      if (rig.earOrAntennaPivot) {
        rig.earOrAntennaPivot.rotation.z = Math.sin(elapsed * 6.4 + (isLeft ? 0 : 1.1)) * 0.11;
      }
      if (rig.eqBars) {
        const energy = lip ? Math.max(0.2, lip.jawOpen * 1.45) : 0.15;
        for (let b = 0; b < rig.eqBars.length; b += 1) {
          const wave = 0.55 + Math.abs(Math.sin(elapsed * 16 + b * 1.1)) * 0.85;
          rig.eqBars[b].scale.y = Math.max(0.16, energy * wave);
        }
      }
    }

    function animateStageAura(
      aura: typeof playerAura,
      rigX: number,
      isActive: boolean,
      isDance: boolean,
      beatPulse: number,
      vocalEnergy: number,
      isPunch: boolean,
      isLeft: boolean,
      dt: number
    ) {
      aura.group.position.x = THREE.MathUtils.damp(aura.group.position.x, rigX, 10, dt);
      const punchBoost = isActive && isPunch ? 0.18 : 0;
      const haloOpacity = isDance
        ? 0.42 + beatPulse * 0.3
        : isActive
        ? 0.42 + vocalEnergy * 0.42 + punchBoost * 1.2
        : 0.12;
      aura.haloMat.opacity = THREE.MathUtils.damp(aura.haloMat.opacity, Math.min(0.88, haloOpacity), 12, dt);
      aura.haloMesh.scale.setScalar(1 + beatPulse * 0.1 + vocalEnergy * 0.18 + punchBoost * 0.65);

      for (let b = 0; b < aura.eqBars.length; b += 1) {
        const wave = 0.45 + Math.abs(Math.sin(elapsed * 11 + b * 0.85 + (isLeft ? 0 : 2))) * 1.3;
        const barHeight = isDance
          ? 0.4 + beatPulse * 1.5 * wave
          : isActive
          ? 0.35 + (vocalEnergy * 2.1 + beatPulse * 0.9 + punchBoost * 2.6) * wave
          : 0.16 + beatPulse * 0.3;
        aura.eqBars[b].scale.y = Math.max(0.15, barHeight);
        aura.eqBars[b].position.y = 0.04 + barHeight * 0.11;
      }
    }

    function tick() {
      if (disposed) return;

      const now = performance.now();
      const rawDt = (now - lastTime) / 1000;
      lastTime = now;
      const dt = Math.min(rawDt, 0.05);

      const cur = propsRef.current;
      if (!cur.paused) {
        elapsed += dt;
      }

      const beatPulse = audioEngine.getBeatPulse();
      const vocalEnergy = audioEngine.getVocalEnergy();
      const lipSample = cur.lipSyncRef.current;
      const quality = cur.qualityRef.current;
      const crowdEnergy = Math.max(40, Math.min(100, cur.crowdEnergyRef.current));

      if (lipSample.isPunchlinePeak && cur.stageActivity === 'battle') {
        hitTrauma = Math.min(1, hitTrauma + dt * 2.2);
      } else {
        hitTrauma = Math.max(0, hitTrauma - dt * 2.6);
      }

      // Pump speaker subwoofer cones & stage rim LED to the live beat
      const coneScale = 1 + beatPulse * 0.14;
      for (let i = 0; i < wooferCones.length; i += 1) {
        wooferCones[i].scale.set(coneScale, 1, coneScale);
      }
      rimMat.emissiveIntensity = 0.55 + beatPulse * 0.85;

      // Spotlight emphasis follows active performer
      const targetPlayerSpot = cur.stageActivity === 'dance' ? 3.8 + beatPulse * 1.4 : cur.activeSide === 'player' ? 4.8 + beatPulse * 1.2 : 1.6;
      const targetRivalSpot = cur.stageActivity === 'dance' ? 3.8 + beatPulse * 1.4 : cur.activeSide === 'rival' ? 4.8 + beatPulse * 1.2 : 1.6;
      playerSpot.intensity = THREE.MathUtils.damp(playerSpot.intensity, targetPlayerSpot, 8, dt);
      rivalSpot.intensity = THREE.MathUtils.damp(rivalSpot.intensity, targetRivalSpot, 8, dt);

      const activeFnfPose: RhythmPose =
        cur.fnfPoseRef && cur.fnfPoseRef.current.until > now
          ? cur.fnfPoseRef.current.pose
          : 'idle';

      // Animate Full-Body Articulated 2.5D/3D Performers + Stage Equalizer Rings
      if (cur.stageActivity === 'dance') {
        const pMove =
          cur.playerDanceMoveRef && cur.playerDanceMoveRef.current.until > now
            ? cur.playerDanceMoveRef.current.move
            : 'idle';
        const rMove =
          cur.rivalDanceMoveRef && cur.rivalDanceMoveRef.current.until > now
            ? cur.rivalDanceMoveRef.current.move
            : 'idle';
        applyDanceOverlay(playerRig, pMove, elapsed, beatPulse, -1.68, 0.36, dt);
        applyDanceOverlay(rivalRig, rMove, elapsed + 0.5, beatPulse, 1.68, -0.36, dt);
        animateStageAura(playerAura, playerRig.root.position.x, true, true, beatPulse, vocalEnergy, false, true, dt);
        animateStageAura(rivalAura, rivalRig.root.position.x, true, true, beatPulse, vocalEnergy, false, false, dt);
      } else {
        const isPlayerActive = cur.stageActivity === 'battle' && cur.activeSide === 'player';
        const isRivalActive = cur.stageActivity === 'battle' && cur.activeSide === 'rival';

        const playerPose = computePerformer3DPose({
          isActive: isPlayerActive,
          animation: isPlayerActive ? cur.activeAnim : cur.opponentAnim,
          mode: cur.mode,
          beatPulse,
          vocalEnergy: isPlayerActive ? vocalEnergy : 0,
          elapsedSec: elapsed,
          isPunchlinePeak: lipSample.isPunchlinePeak,
        });
        const rivalPose = computePerformer3DPose({
          isActive: isRivalActive,
          animation: isRivalActive ? cur.activeAnim : cur.opponentAnim,
          mode: cur.mode,
          beatPulse,
          vocalEnergy: isRivalActive ? vocalEnergy : 0,
          elapsedSec: elapsed + 0.4,
          isPunchlinePeak: lipSample.isPunchlinePeak,
        });

        applyPerformerRig(
          playerRig,
          playerPose,
          isPlayerActive ? lipSample : null,
          -1.82,
          0.42,
          true,
          isPlayerActive,
          beatPulse,
          activeFnfPose,
          dt
        );
        applyPerformerRig(
          rivalRig,
          rivalPose,
          isRivalActive ? lipSample : null,
          1.82,
          -0.42,
          false,
          isRivalActive,
          beatPulse,
          'idle',
          dt
        );
        animateStageAura(
          playerAura,
          playerRig.root.position.x,
          isPlayerActive,
          false,
          beatPulse,
          isPlayerActive ? vocalEnergy : 0,
          lipSample.isPunchlinePeak,
          true,
          dt
        );
        animateStageAura(
          rivalAura,
          rivalRig.root.position.x,
          isRivalActive,
          false,
          beatPulse,
          isRivalActive ? vocalEnergy : 0,
          lipSample.isPunchlinePeak,
          false,
          dt
        );
      }

      // Animate the 4 Famous-Rapper-Inspired Judges reacting dynamically to rhyme quality!
      const judgePoses = computeJudges3DPose(
        cur.stageActivity === 'dance'
          ? { rhymeDensity: 8.8, multisyllabicScore: 8.8, punchlineImpact: 9.0, overallQuality: 8.9 }
          : quality,
        cur.activeSide,
        beatPulse,
        elapsed,
        cur.stageActivity === 'dance' ? beatPulse > 0.65 : lipSample.isPunchlinePeak
      );

      for (let i = 0; i < judgeRigs.length; i += 1) {
        const jRig = judgeRigs[i];
        const jPose = judgePoses[i];

        // Judges are ALWAYS real articulated 3D characters in both HD and 3D stage modes!
        jRig.root.visible = true;
        jRig.torsoGroup.position.y = THREE.MathUtils.damp(
          jRig.torsoGroup.position.y,
          jRig.baseY + jPose.standingOffset,
          9,
          dt
        );
        jRig.torsoGroup.rotation.x = THREE.MathUtils.damp(jRig.torsoGroup.rotation.x, jPose.torsoLean, 9, dt);
        jRig.headGroup.rotation.x = THREE.MathUtils.damp(jRig.headGroup.rotation.x, jPose.headPitch, 10, dt);
        jRig.headGroup.rotation.y = THREE.MathUtils.damp(jRig.headGroup.rotation.y, jPose.headYaw, 8, dt);
        jRig.leftArmPivot.rotation.x = THREE.MathUtils.damp(jRig.leftArmPivot.rotation.x, -jPose.leftArmRaise, 10, dt);
        jRig.rightArmPivot.rotation.x = THREE.MathUtils.damp(
          jRig.rightArmPivot.rotation.x,
          -jPose.rightArmRaise,
          10,
          dt
        );

        const glowTarget =
          jPose.state === 'standing_ovation'
            ? 2.2
            : jPose.state === 'mind_blown'
            ? 1.5
            : jPose.state === 'impressed'
            ? 0.9
            : 0.35;
        jRig.deskLightMat.emissiveIntensity = THREE.MathUtils.damp(
          jRig.deskLightMat.emissiveIntensity,
          glowTarget,
          8,
          dt
        );
        if (jRig.scorePaddleMat) {
          jRig.scorePaddleMat.emissiveIntensity = THREE.MathUtils.damp(
            jRig.scorePaddleMat.emissiveIntensity,
            jPose.state === 'standing_ovation' || jPose.state === 'mind_blown' ? 0.95 : 0.2,
            8,
            dt
          );
        }
      }

      // Throttled live judge reaction state callback (<= 3 Hz so React never churns)
      if (cur.onJudgesLiveUpdate && now - lastJudgeHudEmit > 380) {
        lastJudgeHudEmit = now;
        cur.onJudgesLiveUpdate(judgePoses);
      }

      // Animate HD Multi-Layer Amphitheater Crowd Waves & Glowing Concert Phone Lights!
      const crowdExcitement = (crowdEnergy - 35) / 65; // ~0.1..1.0
      const punchJump = lipSample.isPunchlinePeak || cur.stageActivity === 'dance' ? 0.2 : 0;
      const crowdBounceL = Math.abs(Math.sin(elapsed * (4.2 + crowdExcitement * 2.5))) * (0.07 + crowdExcitement * 0.1 + punchJump) + beatPulse * 0.08;
      const crowdBounceR = Math.abs(Math.sin(elapsed * (4.2 + crowdExcitement * 2.5) + 1.1)) * (0.07 + crowdExcitement * 0.1 + punchJump) + beatPulse * 0.08;
      crowdWingLeft.position.y = 0.68 + crowdBounceL;
      crowdWingRight.position.y = 0.68 + crowdBounceR;
      crowdFrontLeft.position.y = 0.24 + crowdBounceR * 1.1;
      crowdFrontRight.position.y = 0.24 + crowdBounceL * 1.1;

      for (let i = 0; i < PHONE_COUNT; i += 1) {
        const p = phoneLayout[i];
        const lift = Math.abs(Math.sin(elapsed * 4.5 + p.phase)) * (0.1 + crowdExcitement * 0.18 + punchJump) + beatPulse * 0.12;
        const glowPulse = 0.9 + beatPulse * 0.45 + (lipSample.isPunchlinePeak ? 0.45 : 0);
        _dummyObj.position.set(p.x, p.yBase + lift, p.z);
        _dummyObj.rotation.set(0, p.yaw, Math.sin(elapsed * 3.1 + p.phase) * 0.28);
        _dummyObj.scale.setScalar(glowPulse);
        _dummyObj.updateMatrix();
        crowdPhoneInst.setMatrixAt(i, _dummyObj.matrix);
      }
      crowdPhoneInst.instanceMatrix.needsUpdate = true;

      // Smooth Camera Director Interpolation with subtle trauma shake on punchlines
      const camRig = computeCameraTargetRig(
        cur.stageActivity === 'dance' ? 'wide_stage' : cur.cameraPreset,
        cur.activeSide,
        lipSample.isPunchlinePeak,
        quality.overallQuality
      );
      const shakeAmt = hitTrauma * hitTrauma * 0.06;
      _camTargetPos.set(
        camRig.position[0] + Math.sin(elapsed * 29) * shakeAmt,
        camRig.position[1] + Math.cos(elapsed * 23) * shakeAmt,
        camRig.position[2]
      );
      _camTargetLook.set(camRig.lookAt[0], camRig.lookAt[1], camRig.lookAt[2]);

      camera.position.x = THREE.MathUtils.damp(camera.position.x, _camTargetPos.x, 6.8, dt);
      camera.position.y = THREE.MathUtils.damp(camera.position.y, _camTargetPos.y, 6.8, dt);
      camera.position.z = THREE.MathUtils.damp(camera.position.z, _camTargetPos.z, 6.8, dt);

      _camCurrentLook.x = THREE.MathUtils.damp(_camCurrentLook.x, _camTargetLook.x, 7.6, dt);
      _camCurrentLook.y = THREE.MathUtils.damp(_camCurrentLook.y, _camTargetLook.y, 7.6, dt);
      _camCurrentLook.z = THREE.MathUtils.damp(_camCurrentLook.z, _camTargetLook.z, 7.6, dt);
      camera.lookAt(_camCurrentLook);

      if (Math.abs(camera.fov - camRig.fov) > 0.1) {
        camera.fov = THREE.MathUtils.damp(camera.fov, camRig.fov, 6.5, dt);
        camera.updateProjectionMatrix();
      }

      renderer.render(scene, camera);

      if (isSoftwareGl) {
        afterDraw(tick);
      } else {
        frameId = requestAnimationFrame(tick);
      }
    }

    tick();

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      window.clearTimeout(frameId);
      resizeObserver.disconnect();
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      if (loadedVenueTex) loadedVenueTex.dispose();
      cancelCrowdLoad();
      if (loadedCrowdTex) loadedCrowdTex.dispose();
      playerRig.disposables.forEach((d) => d.dispose());
      rivalRig.disposables.forEach((d) => d.dispose());
      judgeRigs.forEach((j) => j.disposables.forEach((d) => d.dispose()));
      disposables.forEach((d) => d.dispose());
      renderer.dispose();
    };
  }, [
    props.venue.id,
    props.player.name,
    props.player.avatarSpecies,
    props.player.skinTone,
    props.player.hairStyle,
    props.player.outfitColor,
    props.player.accessory,
    props.rival.name,
    props.rival.avatarSpecies,
    props.rival.skinTone,
    props.rival.hairStyle,
  ]);

  return (
    <div
      ref={mountRef}
      data-testid="stage-3d-canvas"
      className="w-full h-full relative bg-[#0E0E11] overflow-hidden"
    />
  );
}
