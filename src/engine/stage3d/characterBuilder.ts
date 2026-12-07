import * as THREE from 'three';
import type { AvatarSpeciesId, CharacterConfig, JudgeDefinition } from '../../types/game';

export interface ArticulatedCharacterRig {
  root: THREE.Group;
  bodyPivot: THREE.Group;
  torsoGroup: THREE.Group;
  headGroup: THREE.Group;
  jawGroup: THREE.Group;
  upperLip: THREE.Mesh;
  mouthInner: THREE.Mesh;
  leftBrow: THREE.Mesh;
  rightBrow: THREE.Mesh;
  rightArmPivot: THREE.Group; // Mic upper arm
  rightForearmPivot: THREE.Group; // Mic elbow / forearm
  leftArmPivot: THREE.Group;  // Expressive gesture upper arm
  leftForearmPivot: THREE.Group; // Expressive gesture elbow / forearm
  leftLeg: THREE.Group;
  rightLeg: THREE.Group;
  contactShadow: THREE.Mesh;
  tailPivot?: THREE.Group;
  earOrAntennaPivot?: THREE.Group;
  eqBars?: THREE.Mesh[];
  disposables: Array<{ dispose: () => void }>;
}

export interface JudgeRig3D {
  root: THREE.Group;
  torsoGroup: THREE.Group;
  headGroup: THREE.Group;
  leftArmPivot: THREE.Group;
  rightArmPivot: THREE.Group;
  deskLightMat: THREE.MeshStandardMaterial;
  scorePaddleMat?: THREE.MeshStandardMaterial;
  baseY: number;
  disposables: Array<{ dispose: () => void }>;
}

function createContactShadowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(64, 64, 10, 64, 64, 60);
  grad.addColorStop(0, 'rgba(0,0,0,0.75)');
  grad.addColorStop(0.55, 'rgba(0,0,0,0.34)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createCelToonGradientTexture(): THREE.DataTexture {
  // 4-band Spider-Verse / Gorillaz comic cel-shading ramp
  const bands = new Uint8Array([
    72, 72, 72, 255,
    138, 138, 138, 255,
    210, 210, 210, 255,
    255, 255, 255, 255,
  ]);
  const tex = new THREE.DataTexture(bands, 4, 1, THREE.RGBAFormat);
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Adds a mesh paired with an inverted-hull dark ink contour shell (BackSide)
 * for razor-sharp stylized urban-comic definition & crisp silhouettes.
 */
function addOutlinedMesh(
  parent: THREE.Object3D,
  geometry: THREE.BufferGeometry,
  material: THREE.Material,
  outlineMat: THREE.Material,
  outlineScale = 1.055
): THREE.Mesh {
  const mesh = new THREE.Mesh(geometry, material);
  const outline = new THREE.Mesh(geometry, outlineMat);
  outline.scale.setScalar(outlineScale);
  mesh.add(outline);
  parent.add(mesh);
  return mesh;
}

function addHairGeometry(
  headGroup: THREE.Group,
  hairStyle: CharacterConfig['hairStyle'],
  hairColor: string,
  outlineMat: THREE.Material,
  disposables: Array<{ dispose: () => void }>
): void {
  const hairMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(hairColor || '#151314'),
    roughness: 0.78,
    metalness: 0.08,
  });
  disposables.push(hairMat);

  if (hairStyle === 'raspado') {
    const capGeo = new THREE.SphereGeometry(0.246, 20, 14, 0, Math.PI * 2, 0, Math.PI * 0.5);
    disposables.push(capGeo);
    const cap = addOutlinedMesh(headGroup, capGeo, hairMat, outlineMat, 1.03);
    cap.position.y = 0.025;
    return;
  }

  if (hairStyle === 'black_power') {
    const afroGeo = new THREE.DodecahedronGeometry(0.325, 2);
    disposables.push(afroGeo);
    const afro = addOutlinedMesh(headGroup, afroGeo, hairMat, outlineMat, 1.055);
    afro.position.set(0, 0.145, -0.045);
    afro.scale.set(1.06, 0.96, 1.02);
    return;
  }

  if (hairStyle === 'dreads') {
    const crownGeo = new THREE.SphereGeometry(0.256, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.54);
    const lockGeo = new THREE.CylinderGeometry(0.026, 0.02, 0.36, 8);
    disposables.push(crownGeo, lockGeo);
    const crown = addOutlinedMesh(headGroup, crownGeo, hairMat, outlineMat, 1.045);
    crown.position.y = 0.04;

    for (let i = 0; i < 14; i += 1) {
      const angle = (i / 14) * Math.PI * 2;
      const lx = Math.sin(angle) * 0.24;
      const lz = Math.cos(angle) * 0.228;
      // Keep the entire front face (+Z) completely unobstructed for eyes & lip-sync
      if (lz > 0.02) continue;
      const lock = addOutlinedMesh(headGroup, lockGeo, hairMat, outlineMat, 1.08);
      lock.position.set(lx, -0.02, lz - 0.02);
      lock.rotation.z = -Math.sin(angle) * 0.22;
      lock.rotation.x = 0.18;
    }
    return;
  }

  if (hairStyle === 'trancas') {
    const ridgeGeo = new THREE.CapsuleGeometry(0.029, 0.34, 4, 8);
    disposables.push(ridgeGeo);
    for (let i = -3; i <= 3; i += 1) {
      const braid = addOutlinedMesh(headGroup, ridgeGeo, hairMat, outlineMat, 1.06);
      braid.position.set(i * 0.056, 0.19 - Math.abs(i) * 0.02, -0.03);
      braid.rotation.x = Math.PI * 0.44;
    }
    const backGeo = new THREE.CylinderGeometry(0.18, 0.14, 0.34, 12);
    disposables.push(backGeo);
    const back = addOutlinedMesh(headGroup, backGeo, hairMat, outlineMat, 1.055);
    back.position.set(0, -0.06, -0.185);
    return;
  }

  if (hairStyle === 'moicano') {
    const crestGeo = new THREE.BoxGeometry(0.095, 0.23, 0.44);
    disposables.push(crestGeo);
    const crest = addOutlinedMesh(headGroup, crestGeo, hairMat, outlineMat, 1.07);
    crest.position.set(0, 0.265, -0.02);
    return;
  }

  if (hairStyle === 'coque') {
    const baseGeo = new THREE.SphereGeometry(0.256, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.54);
    const bunGeo = new THREE.SphereGeometry(0.115, 14, 12);
    disposables.push(baseGeo, bunGeo);
    const base = addOutlinedMesh(headGroup, baseGeo, hairMat, outlineMat, 1.045);
    base.position.y = 0.03;
    const bun = addOutlinedMesh(headGroup, bunGeo, hairMat, outlineMat, 1.065);
    bun.position.set(0, 0.265, -0.155);
    return;
  }

  if (hairStyle === 'longo') {
    const topGeo = new THREE.SphereGeometry(0.262, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.56);
    const curtainGeo = new THREE.CylinderGeometry(
      0.245,
      0.28,
      0.56,
      14,
      1,
      true,
      Math.PI * 0.28,
      Math.PI * 1.44
    );
    disposables.push(topGeo, curtainGeo);
    const top = addOutlinedMesh(headGroup, topGeo, hairMat, outlineMat, 1.045);
    top.position.y = 0.035;
    const curtain = new THREE.Mesh(curtainGeo, hairMat);
    curtain.position.set(0, -0.15, -0.035);
    headGroup.add(curtain);
    return;
  }

  // Default: 'fade'
  const fadeTopGeo = new THREE.CylinderGeometry(0.222, 0.238, 0.125, 16);
  disposables.push(fadeTopGeo);
  const fadeTop = addOutlinedMesh(headGroup, fadeTopGeo, hairMat, outlineMat, 1.05);
  fadeTop.position.set(0, 0.215, -0.01);
}

function addAccessories(
  headGroup: THREE.Group,
  torsoGroup: THREE.Group,
  accessory: CharacterConfig['accessory'],
  outlineMat: THREE.Material,
  disposables: Array<{ dispose: () => void }>
): void {
  if (accessory === 'corrente_ouro') {
    const goldMat = new THREE.MeshStandardMaterial({
      color: 0xf0b543,
      metalness: 0.92,
      roughness: 0.16,
      emissive: 0x3d2806,
      emissiveIntensity: 0.25,
    });
    const chainGeo = new THREE.TorusGeometry(0.165, 0.02, 10, 24, Math.PI * 1.15);
    const medallionGeo = new THREE.OctahedronGeometry(0.06, 0);
    disposables.push(goldMat, chainGeo, medallionGeo);

    const chain = addOutlinedMesh(torsoGroup, chainGeo, goldMat, outlineMat, 1.08);
    chain.position.set(0, 0.36, 0.195);
    chain.rotation.x = Math.PI * 0.42;
    chain.rotation.z = Math.PI * 0.92;
    const medallion = addOutlinedMesh(torsoGroup, medallionGeo, goldMat, outlineMat, 1.1);
    medallion.position.set(0, 0.21, 0.245);
    medallion.scale.set(1, 1.2, 0.35);
  } else if (accessory === 'oculos_escuros') {
    const frameMat = new THREE.MeshStandardMaterial({
      color: 0x101014,
      metalness: 0.6,
      roughness: 0.14,
    });
    const lensMat = new THREE.MeshStandardMaterial({
      color: 0x121926,
      metalness: 0.92,
      roughness: 0.06,
      emissive: 0x182538,
      emissiveIntensity: 0.3,
    });
    const lensGeo = new THREE.BoxGeometry(0.118, 0.066, 0.026);
    const bridgeGeo = new THREE.BoxGeometry(0.052, 0.02, 0.022);
    disposables.push(frameMat, lensMat, lensGeo, bridgeGeo);

    const leftLens = addOutlinedMesh(headGroup, lensGeo, lensMat, outlineMat, 1.09);
    leftLens.position.set(-0.084, 0.048, 0.236);
    const rightLens = addOutlinedMesh(headGroup, lensGeo, lensMat, outlineMat, 1.09);
    rightLens.position.set(0.084, 0.048, 0.236);
    const bridge = new THREE.Mesh(bridgeGeo, frameMat);
    bridge.position.set(0, 0.055, 0.236);
    headGroup.add(bridge);
  } else if (accessory === 'bone_aba_reta') {
    const capMat = new THREE.MeshStandardMaterial({
      color: 0x1d1f29,
      roughness: 0.72,
      metalness: 0.12,
    });
    const accentMat = new THREE.MeshStandardMaterial({
      color: 0xe5a93b,
      roughness: 0.28,
      metalness: 0.7,
    });
    const domeGeo = new THREE.SphereGeometry(0.262, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.5);
    const brimGeo = new THREE.BoxGeometry(0.37, 0.026, 0.23);
    const emblemGeo = new THREE.BoxGeometry(0.064, 0.064, 0.016);
    disposables.push(capMat, accentMat, domeGeo, brimGeo, emblemGeo);

    const dome = addOutlinedMesh(headGroup, domeGeo, capMat, outlineMat, 1.05);
    dome.position.y = 0.072;
    const brim = addOutlinedMesh(headGroup, brimGeo, capMat, outlineMat, 1.06);
    brim.position.set(0, 0.092, 0.242);
    const emblem = new THREE.Mesh(emblemGeo, accentMat);
    emblem.position.set(0, 0.175, 0.252);
    headGroup.add(emblem);
  } else if (accessory === 'bandana') {
    const bandMat = new THREE.MeshStandardMaterial({
      color: 0xc22b33,
      roughness: 0.78,
      metalness: 0.06,
    });
    const bandGeo = new THREE.TorusGeometry(0.24, 0.034, 8, 24);
    disposables.push(bandMat, bandGeo);
    const band = addOutlinedMesh(headGroup, bandGeo, bandMat, outlineMat, 1.07);
    band.position.y = 0.128;
    band.rotation.x = Math.PI / 2;
  } else if (accessory === 'fone_pescoco') {
    const cupMat = new THREE.MeshStandardMaterial({
      color: 0x1e212c,
      roughness: 0.3,
      metalness: 0.72,
    });
    const goldRingMat = new THREE.MeshStandardMaterial({
      color: 0xe5a93b,
      roughness: 0.2,
      metalness: 0.9,
    });
    const bandGeo = new THREE.TorusGeometry(0.168, 0.022, 8, 18, Math.PI);
    const cupGeo = new THREE.CylinderGeometry(0.064, 0.064, 0.048, 14);
    disposables.push(cupMat, goldRingMat, bandGeo, cupGeo);

    const band = addOutlinedMesh(torsoGroup, bandGeo, cupMat, outlineMat, 1.08);
    band.position.set(0, 0.39, 0.02);
    band.rotation.x = Math.PI * 0.55;
    const cupL = addOutlinedMesh(torsoGroup, cupGeo, goldRingMat, outlineMat, 1.08);
    cupL.position.set(-0.155, 0.37, 0.085);
    cupL.rotation.z = Math.PI / 2;
    const cupR = addOutlinedMesh(torsoGroup, cupGeo, goldRingMat, outlineMat, 1.08);
    cupR.position.set(0.155, 0.37, 0.085);
    cupR.rotation.z = Math.PI / 2;
  }
}

/**
 * Builds an articulated, high-definition contoured 3D MC supporting 7 Avatar Species:
 * Humano, Robô Ciborgue, Raposa Urbana, Marciano Cósmico, Andrógino Cyber, Lobo Alfa, Oni Cibernético.
 */
export function buildMCCharacter3D(
  config: CharacterConfig,
  isLeftSide: boolean
): ArticulatedCharacterRig {
  const disposables: Array<{ dispose: () => void }> = [];
  const root = new THREE.Group();
  const species: AvatarSpeciesId = config.avatarSpecies || 'humano';

  // Crisp graphic ink outline material shared across all character parts
  const outlineMat = new THREE.MeshBasicMaterial({
    color: 0x07070b,
    side: THREE.BackSide,
  });
  disposables.push(outlineMat);

  const toonGradient = createCelToonGradientTexture();
  disposables.push(toonGradient);

  const skinColor =
    species === 'robo'
      ? new THREE.Color('#7B8696')
      : species === 'marciano'
      ? new THREE.Color(config.skinTone || '#4E9E70')
      : species === 'raposa'
      ? new THREE.Color('#D96B27')
      : species === 'lobo'
      ? new THREE.Color('#586274')
      : species === 'oni'
      ? new THREE.Color('#B53838')
      : new THREE.Color(config.skinTone || '#9E6846');

  const skinMat =
    species === 'robo'
      ? new THREE.MeshStandardMaterial({
          color: skinColor,
          roughness: 0.24,
          metalness: 0.85,
        })
      : new THREE.MeshToonMaterial({
          color: skinColor,
          gradientMap: toonGradient,
        });

  const secondaryColor =
    species === 'raposa'
      ? 0xf5e8d0
      : species === 'lobo'
      ? 0xc8ceda
      : species === 'robo'
      ? 0x1b222e
      : species === 'androgeno'
      ? 0xd6b5f8
      : 0x242630;

  const secondaryFurOrTrimMat =
    species === 'robo'
      ? new THREE.MeshStandardMaterial({
          color: secondaryColor,
          roughness: 0.26,
          metalness: 0.78,
        })
      : new THREE.MeshToonMaterial({
          color: secondaryColor,
          gradientMap: toonGradient,
        });

  const outfitMat = new THREE.MeshToonMaterial({
    color: new THREE.Color(config.outfitColor || '#242731'),
    gradientMap: toonGradient,
  });
  const innerShirtMat = new THREE.MeshToonMaterial({
    color: 0x151720,
    gradientMap: toonGradient,
  });
  const pantsMat = new THREE.MeshToonMaterial({
    color: 0x191c26,
    gradientMap: toonGradient,
  });
  const sneakerMidsoleMat = new THREE.MeshToonMaterial({
    color: 0xf4f1e8,
    gradientMap: toonGradient,
  });
  const accentHex =
    species === 'robo'
      ? 0x4ecbff
      : species === 'marciano'
      ? 0x5be39c
      : species === 'androgeno'
      ? 0xd8a2f4
      : isLeftSide
      ? 0xe5a93b
      : 0xdc3838;

  const accentTrimMat = new THREE.MeshStandardMaterial({
    color: accentHex,
    emissive: accentHex,
    emissiveIntensity: species === 'robo' || species === 'marciano' || species === 'oni' ? 0.85 : 0.28,
    roughness: 0.24,
    metalness: 0.72,
  });

  disposables.push(
    skinMat,
    secondaryFurOrTrimMat,
    outfitMat,
    innerShirtMat,
    pantsMat,
    sneakerMidsoleMat,
    accentTrimMat
  );

  // Soft radial contact shadow grounded on stage
  const shadowTex = createContactShadowTexture();
  const shadowGeo = new THREE.CircleGeometry(0.68, 24);
  const shadowMat = new THREE.MeshBasicMaterial({
    map: shadowTex,
    transparent: true,
    depthWrite: false,
    opacity: 0.78,
  });
  disposables.push(shadowTex, shadowGeo, shadowMat);
  const contactShadow = new THREE.Mesh(shadowGeo, shadowMat);
  contactShadow.rotation.x = -Math.PI / 2;
  contactShadow.position.y = 0.015;
  root.add(contactShadow);

  const bodyPivot = new THREE.Group();
  root.add(bodyPivot);

  // ============================================================================
  // 1. SCULPTED STREETWEAR LEGS & CHUNKY HIGH-TOP SNEAKERS (With Crisp Contours)
  // ============================================================================
  const thighGeo = new THREE.CylinderGeometry(0.118, 0.102, 0.36, 12);
  const shinGeo = new THREE.CylinderGeometry(0.104, 0.09, 0.34, 12);
  const soleGeo = new THREE.BoxGeometry(0.185, 0.055, 0.31);
  const shoeUpperGeo = new THREE.BoxGeometry(0.17, 0.095, 0.24);
  const shoeToeGeo = new THREE.SphereGeometry(0.085, 10, 8);
  disposables.push(thighGeo, shinGeo, soleGeo, shoeUpperGeo, shoeToeGeo);

  const buildLeg = (xPos: number) => {
    const legGroup = new THREE.Group();
    legGroup.position.set(xPos, 0, 0);

    const thigh = addOutlinedMesh(legGroup, thighGeo, pantsMat, outlineMat, 1.06);
    thigh.position.y = 0.62;
    thigh.castShadow = true;

    const shin = addOutlinedMesh(legGroup, shinGeo, pantsMat, outlineMat, 1.06);
    shin.position.y = 0.31;
    shin.castShadow = true;

    // Chunky high-top sneaker (sole + colored upper + toe cap + accent stripe)
    const sole = addOutlinedMesh(legGroup, soleGeo, sneakerMidsoleMat, outlineMat, 1.06);
    sole.position.set(0, 0.028, 0.045);

    const upper = addOutlinedMesh(legGroup, shoeUpperGeo, outfitMat, outlineMat, 1.06);
    upper.position.set(0, 0.098, 0.015);

    const toe = addOutlinedMesh(legGroup, shoeToeGeo, sneakerMidsoleMat, outlineMat, 1.06);
    toe.position.set(0, 0.078, 0.14);
    toe.scale.set(0.95, 0.55, 0.85);

    bodyPivot.add(legGroup);
    return legGroup;
  };

  const leftLeg = buildLeg(-0.165);
  const rightLeg = buildLeg(0.165);

  // ============================================================================
  // 2. SCULPTED LAYERED TORSO / JACKET / HOODIE (Tapered Silhouette + Contours)
  // ============================================================================
  const torsoGroup = new THREE.Group();
  torsoGroup.position.set(0, 0.8, 0);
  bodyPivot.add(torsoGroup);

  const isSleek = config.gender === 'feminino' || config.gender === 'androgeno' || species === 'androgeno';
  const chestRadiusTop = isSleek ? 0.24 : 0.29;
  const waistRadiusBottom = isSleek ? 0.18 : 0.22;

  const torsoGeo = new THREE.CylinderGeometry(chestRadiusTop, waistRadiusBottom, 0.68, 14);
  const chestInsetGeo = new THREE.BoxGeometry(0.16, 0.56, 0.04);
  const lapelGeo = new THREE.BoxGeometry(0.07, 0.44, 0.05);
  const hoodCollarGeo = new THREE.TorusGeometry(0.175, 0.058, 10, 20);
  const beltGeo = new THREE.CylinderGeometry(waistRadiusBottom + 0.012, waistRadiusBottom + 0.012, 0.065, 14);
  const buckleGeo = new THREE.BoxGeometry(0.085, 0.06, 0.04);
  disposables.push(torsoGeo, chestInsetGeo, lapelGeo, hoodCollarGeo, beltGeo, buckleGeo);

  const torsoMesh = addOutlinedMesh(torsoGroup, torsoGeo, outfitMat, outlineMat, 1.05);
  torsoMesh.position.y = 0.35;
  torsoMesh.scale.set(1.06, 1, 0.66);
  torsoMesh.castShadow = true;

  // Inner shirt V-front & twin jacket lapels positioned cleanly proud of torso surface (zero z-fighting)
  const innerFront = new THREE.Mesh(chestInsetGeo, innerShirtMat);
  innerFront.position.set(0, 0.35, 0.19);
  torsoGroup.add(innerFront);

  const lapelL = addOutlinedMesh(torsoGroup, lapelGeo, outfitMat, outlineMat, 1.06);
  lapelL.position.set(-0.115, 0.41, 0.208);
  lapelL.rotation.z = 0.11;
  const lapelR = addOutlinedMesh(torsoGroup, lapelGeo, outfitMat, outlineMat, 1.06);
  lapelR.position.set(0.115, 0.41, 0.208);
  lapelR.rotation.z = -0.11;

  // Graphic streetwear zipper / chest trim stripes on jacket
  const stripeGeo = new THREE.BoxGeometry(0.018, 0.46, 0.02);
  disposables.push(stripeGeo);
  [-0.072, 0.072].forEach((sx) => {
    const stripe = new THREE.Mesh(stripeGeo, accentTrimMat);
    stripe.position.set(sx, 0.36, 0.228);
    torsoGroup.add(stripe);
  });

  // Sculpted hoodie collar / fur ruff / cyber-collar depending on species
  const hoodCollar = addOutlinedMesh(
    torsoGroup,
    hoodCollarGeo,
    species === 'lobo' || species === 'androgeno' ? secondaryFurOrTrimMat : outfitMat,
    outlineMat,
    1.07
  );
  hoodCollar.position.set(0, 0.68, -0.02);
  hoodCollar.rotation.x = Math.PI * 0.48;

  // Belt & metallic buckle
  const belt = addOutlinedMesh(torsoGroup, beltGeo, innerShirtMat, outlineMat, 1.05);
  belt.position.y = 0.04;
  belt.scale.set(1.06, 1, 0.68);
  const buckle = addOutlinedMesh(torsoGroup, buckleGeo, accentTrimMat, outlineMat, 1.1);
  buckle.position.set(0, 0.04, 0.184);

  // Species-specific chest detail (Robot Arc Core / Oni Shoulder Pauldrons / Androgynous Mantle / Fox & Wolf Tail!)
  let tailPivot: THREE.Group | undefined;
  if (species === 'robo') {
    const coreGeo = new THREE.OctahedronGeometry(0.068, 0);
    const pauldronGeo = new THREE.SphereGeometry(0.12, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.55);
    disposables.push(coreGeo, pauldronGeo);
    const core = addOutlinedMesh(torsoGroup, coreGeo, accentTrimMat, outlineMat, 1.1);
    core.position.set(0, 0.44, 0.232);
    core.scale.set(1, 1, 0.36);

    [-1, 1].forEach((dir) => {
      const pauldron = addOutlinedMesh(torsoGroup, pauldronGeo, skinMat, outlineMat, 1.07);
      pauldron.position.set(dir * (chestRadiusTop + 0.05), 0.62, 0);
      pauldron.rotation.z = -dir * 0.35;
    });
  } else if (species === 'oni') {
    const plateGeo = new THREE.BoxGeometry(0.16, 0.07, 0.22);
    disposables.push(plateGeo);
    [-1, 1].forEach((dir) => {
      const plate = addOutlinedMesh(torsoGroup, plateGeo, accentTrimMat, outlineMat, 1.08);
      plate.position.set(dir * (chestRadiusTop + 0.06), 0.65, 0);
      plate.rotation.z = -dir * 0.22;
    });
  } else if (species === 'raposa' || species === 'lobo') {
    // Lush multi-segment animated fox / wolf tail!
    tailPivot = new THREE.Group();
    tailPivot.position.set(0, 0.08, -0.18);
    const tailBaseGeo = new THREE.ConeGeometry(0.145, 0.55, 10);
    const tailTipGeo = new THREE.ConeGeometry(0.135, 0.26, 10);
    disposables.push(tailBaseGeo, tailTipGeo);

    const tailBase = addOutlinedMesh(tailPivot, tailBaseGeo, skinMat, outlineMat, 1.07);
    tailBase.position.set(0, 0.12, -0.22);
    tailBase.rotation.x = -Math.PI * 0.65;

    const tailTip = addOutlinedMesh(tailPivot, tailTipGeo, secondaryFurOrTrimMat, outlineMat, 1.07);
    tailTip.position.set(0, 0.26, -0.45);
    tailTip.rotation.x = Math.PI * 0.34;
    torsoGroup.add(tailPivot);
  }

  // ============================================================================
  // 3. NECK & HIGH-DEFINITION SPECIES HEAD + EXPRESSIVE LIP-SYNC JAW
  // ============================================================================
  const neckGeo = new THREE.CylinderGeometry(0.082, 0.095, 0.16, 12);
  disposables.push(neckGeo);
  const neck = addOutlinedMesh(torsoGroup, neckGeo, skinMat, outlineMat, 1.06);
  neck.position.set(0, 0.75, 0);

  const headGroup = new THREE.Group();
  headGroup.position.set(0, 0.99, 0);
  torsoGroup.add(headGroup);

  const craniumGeo =
    species === 'robo'
      ? new THREE.CylinderGeometry(0.215, 0.195, 0.44, 8)
      : new THREE.SphereGeometry(0.245, 22, 18);
  disposables.push(craniumGeo);

  const headMesh = addOutlinedMesh(headGroup, craniumGeo, skinMat, outlineMat, 1.055);
  if (species === 'marciano') {
    headMesh.scale.set(0.92, 1.24, 1.02);
    headMesh.position.y = 0.04;
  } else if (species === 'androgeno') {
    headMesh.scale.set(0.88, 1.12, 0.96);
  } else if (species !== 'robo') {
    headMesh.scale.set(0.95, 1.07, 0.98);
  }
  headMesh.castShadow = true;

  // Expressive Eyes & Brows
  const eyeWhiteMat = new THREE.MeshStandardMaterial({
    color: species === 'oni' ? 0xf6b93b : 0xf8f8f5,
    emissive: species === 'oni' ? 0xc26d10 : 0x000000,
    emissiveIntensity: species === 'oni' ? 0.6 : 0,
    roughness: 0.18,
  });
  const irisColor =
    species === 'raposa'
      ? 0xf2a72b
      : species === 'lobo'
      ? 0xe8b93a
      : species === 'androgeno'
      ? 0xc678ff
      : 0x3b2a22;
  const irisMat = new THREE.MeshStandardMaterial({
    color: irisColor,
    emissive: species === 'androgeno' || species === 'raposa' ? irisColor : 0x000000,
    emissiveIntensity: species === 'androgeno' ? 0.55 : 0.15,
    roughness: 0.16,
  });
  const pupilMat = new THREE.MeshStandardMaterial({ color: 0x08080c, roughness: 0.1 });
  const glintMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const browMat = new THREE.MeshStandardMaterial({
    color: species === 'robo' ? accentHex : 0x141214,
    emissive: species === 'robo' ? accentHex : 0x000000,
    emissiveIntensity: species === 'robo' ? 0.7 : 0,
    roughness: 0.7,
  });
  const browGeo = new THREE.BoxGeometry(0.084, 0.02, 0.024);
  disposables.push(eyeWhiteMat, irisMat, pupilMat, glintMat, browMat, browGeo);

  const leftBrow = new THREE.Mesh(browGeo, browMat);
  leftBrow.position.set(-0.082, 0.108, 0.228);
  const rightBrow = new THREE.Mesh(browGeo, browMat);
  rightBrow.position.set(0.082, 0.108, 0.228);

  let earOrAntennaPivot: THREE.Group | undefined;
  let eqBars: THREE.Mesh[] | undefined;

  if (species === 'robo') {
    // Sleek glowing panoramic cyber-visor + animated digital eyes + twin radio antennae
    const visorGeo = new THREE.BoxGeometry(0.36, 0.115, 0.14);
    const visorMat = new THREE.MeshStandardMaterial({
      color: 0x0b121c,
      metalness: 0.92,
      roughness: 0.08,
    });
    const ledEyeGeo = new THREE.BoxGeometry(0.085, 0.032, 0.02);
    const ledMat = new THREE.MeshBasicMaterial({ color: accentHex });
    disposables.push(visorGeo, visorMat, ledEyeGeo, ledMat);

    const visor = addOutlinedMesh(headGroup, visorGeo, visorMat, outlineMat, 1.06);
    visor.position.set(0, 0.055, 0.155);
    const ledL = new THREE.Mesh(ledEyeGeo, ledMat);
    ledL.position.set(-0.082, 0.055, 0.232);
    const ledR = new THREE.Mesh(ledEyeGeo, ledMat);
    ledR.position.set(0.082, 0.055, 0.232);
    headGroup.add(ledL, ledR, leftBrow, rightBrow);

    earOrAntennaPivot = new THREE.Group();
    const antStemGeo = new THREE.CylinderGeometry(0.012, 0.016, 0.24, 8);
    const antTipGeo = new THREE.SphereGeometry(0.028, 8, 8);
    disposables.push(antStemGeo, antTipGeo);
    [-0.22, 0.22].forEach((ax) => {
      const stem = addOutlinedMesh(earOrAntennaPivot!, antStemGeo, skinMat, outlineMat, 1.15);
      stem.position.set(ax, 0.16, -0.02);
      const tip = new THREE.Mesh(antTipGeo, ledMat);
      tip.position.set(ax, 0.29, -0.02);
      earOrAntennaPivot!.add(tip);
    });
    headGroup.add(earOrAntennaPivot);
  } else if (species === 'marciano') {
    // Large glossy almond cosmic eyes + twin bobbing luminous Martian antennae!
    const alienEyeGeo = new THREE.SphereGeometry(0.068, 14, 12);
    const alienEyeMat = new THREE.MeshStandardMaterial({
      color: 0x070a12,
      metalness: 0.95,
      roughness: 0.04,
      emissive: 0x10332d,
      emissiveIntensity: 0.45,
    });
    const glintGeo = new THREE.SphereGeometry(0.014, 8, 8);
    disposables.push(alienEyeGeo, alienEyeMat, glintGeo);

    [-1, 1].forEach((dir) => {
      const eye = addOutlinedMesh(headGroup, alienEyeGeo, alienEyeMat, outlineMat, 1.08);
      eye.position.set(dir * 0.092, 0.058, 0.2);
      eye.scale.set(1.12, 0.72, 0.52);
      eye.rotation.z = dir * 0.28;

      const glint = new THREE.Mesh(glintGeo, glintMat);
      glint.position.set(dir * 0.078, 0.072, 0.238);
      headGroup.add(glint);
    });
    headGroup.add(leftBrow, rightBrow);

    earOrAntennaPivot = new THREE.Group();
    const stemGeo = new THREE.CylinderGeometry(0.012, 0.018, 0.28, 8);
    const bulbGeo = new THREE.SphereGeometry(0.042, 10, 10);
    const bulbMat = new THREE.MeshStandardMaterial({
      color: 0x6dffb2,
      emissive: 0x4ef59b,
      emissiveIntensity: 1.1,
      roughness: 0.2,
    });
    disposables.push(stemGeo, bulbGeo, bulbMat);
    [-1, 1].forEach((dir) => {
      const stem = addOutlinedMesh(earOrAntennaPivot!, stemGeo, skinMat, outlineMat, 1.15);
      stem.position.set(dir * 0.12, 0.34, 0.02);
      stem.rotation.z = -dir * 0.28;
      const bulb = addOutlinedMesh(earOrAntennaPivot!, bulbGeo, bulbMat, outlineMat, 1.08);
      bulb.position.set(dir * 0.16, 0.48, 0.02);
    });
    headGroup.add(earOrAntennaPivot);
  } else {
    // High-definition expressive eyes with sclera + iris + pupil + bright specular catchlight
    const eyeGeo = new THREE.SphereGeometry(0.036, 12, 10);
    const irisGeo = new THREE.SphereGeometry(0.024, 10, 8);
    const pupilGeo = new THREE.SphereGeometry(0.014, 8, 8);
    const glintGeo = new THREE.SphereGeometry(0.008, 6, 6);
    disposables.push(eyeGeo, irisGeo, pupilGeo, glintGeo);

    [-1, 1].forEach((dir) => {
      const ex = dir * 0.082;
      const eye = new THREE.Mesh(eyeGeo, eyeWhiteMat);
      eye.position.set(ex, 0.056, 0.208);
      const iris = new THREE.Mesh(irisGeo, irisMat);
      iris.position.set(ex, 0.056, 0.23);
      const pupil = new THREE.Mesh(pupilGeo, pupilMat);
      pupil.position.set(ex, 0.056, 0.244);
      const glint = new THREE.Mesh(glintGeo, glintMat);
      glint.position.set(ex + 0.008, 0.066, 0.252);
      headGroup.add(eye, iris, pupil, glint);
    });
    headGroup.add(leftBrow, rightBrow);

    // Species-specific cranial silhouettes: Fox/Wolf Snout + Ears OR Oni Horns OR Human/Androgynous Nose + Ears
    if (species === 'raposa' || species === 'lobo') {
      const snoutGeo = new THREE.ConeGeometry(0.11, 0.24, 10);
      const noseTipGeo = new THREE.SphereGeometry(0.034, 10, 8);
      const cheekTuftGeo = new THREE.ConeGeometry(0.065, 0.14, 6);
      const earOuterGeo = new THREE.ConeGeometry(0.085, 0.25, 8);
      const earInnerGeo = new THREE.ConeGeometry(0.052, 0.17, 6);
      const noseMat = new THREE.MeshStandardMaterial({ color: 0x101014, roughness: 0.22 });
      disposables.push(snoutGeo, noseTipGeo, cheekTuftGeo, earOuterGeo, earInnerGeo, noseMat);

      const snout = addOutlinedMesh(headGroup, snoutGeo, skinMat, outlineMat, 1.06);
      snout.position.set(0, -0.025, 0.25);
      snout.rotation.x = Math.PI * 0.52;
      snout.scale.set(1.05, 1, 0.72);

      const noseTip = addOutlinedMesh(headGroup, noseTipGeo, noseMat, outlineMat, 1.1);
      noseTip.position.set(0, -0.012, 0.37);

      // Cheek fur tufts
      [-1, 1].forEach((dir) => {
        const tuft = addOutlinedMesh(headGroup, cheekTuftGeo, secondaryFurOrTrimMat, outlineMat, 1.08);
        tuft.position.set(dir * 0.22, -0.05, 0.04);
        tuft.rotation.z = -dir * 1.15;
      });

      // Tall twitching animal ears!
      earOrAntennaPivot = new THREE.Group();
      [-1, 1].forEach((dir) => {
        const ear = addOutlinedMesh(earOrAntennaPivot!, earOuterGeo, skinMat, outlineMat, 1.07);
        ear.position.set(dir * 0.145, 0.27, 0.0);
        ear.rotation.z = -dir * 0.22;
        const inner = new THREE.Mesh(earInnerGeo, secondaryFurOrTrimMat);
        inner.position.set(dir * 0.145, 0.255, 0.032);
        inner.rotation.z = -dir * 0.22;
        earOrAntennaPivot!.add(inner);
      });
      headGroup.add(earOrAntennaPivot);
    } else if (species === 'oni') {
      const hornGeo = new THREE.ConeGeometry(0.048, 0.26, 8);
      const hornMat = new THREE.MeshStandardMaterial({
        color: 0xf0c975,
        metalness: 0.45,
        roughness: 0.3,
      });
      const noseGeo = new THREE.ConeGeometry(0.035, 0.08, 8);
      disposables.push(hornGeo, hornMat, noseGeo);

      [-1, 1].forEach((dir) => {
        const horn = addOutlinedMesh(headGroup, hornGeo, hornMat, outlineMat, 1.08);
        horn.position.set(dir * 0.13, 0.25, 0.09);
        horn.rotation.z = -dir * 0.34;
        horn.rotation.x = 0.28;
      });
      const nose = addOutlinedMesh(headGroup, noseGeo, skinMat, outlineMat, 1.08);
      nose.position.set(0, -0.005, 0.242);
      nose.rotation.x = Math.PI * 0.32;
    } else {
      // Sculpted Human / Androgynous ears & nose bridge
      const earGeo = new THREE.SphereGeometry(0.05, 10, 10);
      const noseGeo = new THREE.ConeGeometry(0.032, 0.082, 8);
      disposables.push(earGeo, noseGeo);

      [-1, 1].forEach((dir) => {
        const ear = addOutlinedMesh(headGroup, earGeo, skinMat, outlineMat, 1.08);
        ear.position.set(dir * 0.228, 0.008, -0.01);
        ear.scale.set(0.65, 1.15, 0.8);
      });
      const nose = addOutlinedMesh(headGroup, noseGeo, skinMat, outlineMat, 1.06);
      nose.position.set(0, -0.002, 0.242);
      nose.rotation.x = Math.PI * 0.32;
    }
  }

  // ============================================================================
  // 4. ARTICULATED LIP-SYNC MOUTH ASSEMBLY (Species-Specific!)
  // ============================================================================
  const lipMat = new THREE.MeshStandardMaterial({
    color:
      species === 'robo'
        ? 0x1a202c
        : species === 'androgeno'
        ? 0x702546
        : skinColor.clone().multiplyScalar(0.68),
    roughness: 0.42,
  });
  const mouthCavityMat = new THREE.MeshStandardMaterial({ color: 0x24090e, roughness: 0.9 });
  const teethMat = new THREE.MeshStandardMaterial({ color: 0xf7f5ee, roughness: 0.2 });

  const isSnoutSpecies = species === 'raposa' || species === 'lobo';
  const mouthZ = isSnoutSpecies ? 0.255 : 0.225;
  const upperLipGeo = new THREE.BoxGeometry(isSnoutSpecies ? 0.095 : 0.106, 0.014, 0.024);
  const mouthInnerGeo = new THREE.BoxGeometry(isSnoutSpecies ? 0.086 : 0.095, 0.048, 0.024);
  const jawMeshGeo = isSnoutSpecies
    ? new THREE.BoxGeometry(0.098, 0.032, 0.125)
    : new THREE.BoxGeometry(0.128, 0.044, 0.075);
  const teethGeo = new THREE.BoxGeometry(0.078, 0.014, 0.018);
  disposables.push(lipMat, mouthCavityMat, teethMat, upperLipGeo, mouthInnerGeo, jawMeshGeo, teethGeo);

  const upperLip = new THREE.Mesh(upperLipGeo, lipMat);
  upperLip.position.set(0, isSnoutSpecies ? -0.062 : -0.068, mouthZ);

  const mouthInner = new THREE.Mesh(mouthInnerGeo, mouthCavityMat);
  mouthInner.position.set(0, isSnoutSpecies ? -0.08 : -0.092, mouthZ - 0.014);
  mouthInner.scale.y = 0.24;

  const upperTeeth = new THREE.Mesh(teethGeo, teethMat);
  upperTeeth.position.set(0, isSnoutSpecies ? -0.07 : -0.078, mouthZ - 0.004);

  const jawGroup = new THREE.Group();
  jawGroup.position.set(0, isSnoutSpecies ? -0.086 : -0.104, mouthZ - 0.028);

  if (species === 'robo') {
    // Sleek recessed cyber-voice grill + 5 bright cyan audio-equalizer bars!
    const grillGeo = new THREE.BoxGeometry(0.185, 0.084, 0.026);
    const grillMat = new THREE.MeshStandardMaterial({
      color: 0x0b111b,
      roughness: 0.25,
      metalness: 0.85,
    });
    disposables.push(grillGeo, grillMat);
    const grill = addOutlinedMesh(headGroup, grillGeo, grillMat, outlineMat, 1.07);
    grill.position.set(0, -0.092, 0.212);

    eqBars = [];
    const barGeo = new THREE.BoxGeometry(0.022, 0.062, 0.018);
    const barMat = new THREE.MeshBasicMaterial({ color: accentHex });
    disposables.push(barGeo, barMat);
    for (let i = -2; i <= 2; i += 1) {
      const bar = new THREE.Mesh(barGeo, barMat);
      bar.position.set(i * 0.032, -0.092, 0.232);
      headGroup.add(bar);
      eqBars.push(bar);
    }
    upperLip.visible = false;
    mouthInner.visible = false;
  } else {
    const lowerLipMesh = new THREE.Mesh(upperLipGeo, lipMat);
    lowerLipMesh.position.set(0, 0.01, 0.024);
    const chinMesh = addOutlinedMesh(
      jawGroup,
      jawMeshGeo,
      isSnoutSpecies ? secondaryFurOrTrimMat : skinMat,
      outlineMat,
      1.06
    );
    if (isSnoutSpecies) {
      // Sleek tapered fox/wolf lower muzzle tucked seamlessly beneath the snout
      chinMesh.position.set(0, -0.014, 0.012);
    } else {
      chinMesh.position.set(0, -0.018, -0.01);
    }
    jawGroup.add(lowerLipMesh);
    headGroup.add(upperTeeth);
  }

  // Fox/Wolf/Oni crisp fangs on upper teeth for extra character!
  if (species === 'raposa' || species === 'lobo' || species === 'oni') {
    const fangGeo = new THREE.ConeGeometry(0.008, 0.022, 6);
    disposables.push(fangGeo);
    [-0.03, 0.03].forEach((fx) => {
      const fang = new THREE.Mesh(fangGeo, teethMat);
      fang.position.set(fx, isSnoutSpecies ? -0.08 : -0.088, mouthZ - 0.002);
      fang.rotation.x = Math.PI;
      headGroup.add(fang);
    });
  }

  headGroup.add(upperLip, mouthInner, jawGroup);

  // Add hair for Humano, Andrógino, Oni (and optional Mohawk/Dreads if not Robot/Alien/Fox/Wolf)
  if (species === 'humano' || species === 'androgeno' || species === 'oni') {
    addHairGeometry(headGroup, config.hairStyle, config.hairColor, outlineMat, disposables);
  }
  addAccessories(headGroup, torsoGroup, config.accessory, outlineMat, disposables);

  // ============================================================================
  // 5. ARTICULATED UPPER ARMS, ELBOWS, FOREARMS, HANDS & STAGE MICROPHONE
  // ============================================================================
  const shoulderGeo = new THREE.SphereGeometry(0.095, 10, 8);
  const upperArmGeo = new THREE.CapsuleGeometry(0.074, 0.17, 6, 12);
  const elbowGeo = new THREE.SphereGeometry(0.072, 10, 8);
  const forearmGeo = new THREE.CapsuleGeometry(0.064, 0.16, 6, 12);
  const cuffGeo = new THREE.CylinderGeometry(0.068, 0.068, 0.052, 10);
  const handGeo = new THREE.SphereGeometry(0.068, 10, 10);
  const micHandleGeo = new THREE.CylinderGeometry(0.022, 0.017, 0.23, 10);
  const micRingGeo = new THREE.TorusGeometry(0.038, 0.008, 8, 14);
  const micHeadGeo = new THREE.SphereGeometry(0.046, 12, 10);
  const micMat = new THREE.MeshStandardMaterial({ color: 0x16171d, roughness: 0.3, metalness: 0.8 });
  const micGrilleMat = new THREE.MeshStandardMaterial({
    color: 0xe6e2d8,
    roughness: 0.22,
    metalness: 0.94,
  });
  disposables.push(
    shoulderGeo,
    upperArmGeo,
    elbowGeo,
    forearmGeo,
    cuffGeo,
    handGeo,
    micHandleGeo,
    micRingGeo,
    micHeadGeo,
    micMat,
    micGrilleMat
  );

  const armX = chestRadiusTop + 0.075;

  // Right Arm (Microphone Arm with true elbow joint)
  const rightArmPivot = new THREE.Group();
  rightArmPivot.position.set(armX, 0.59, 0);
  addOutlinedMesh(rightArmPivot, shoulderGeo, outfitMat, outlineMat, 1.07);
  const rightUpperMesh = addOutlinedMesh(rightArmPivot, upperArmGeo, outfitMat, outlineMat, 1.06);
  rightUpperMesh.position.y = -0.14;

  const rightForearmPivot = new THREE.Group();
  rightForearmPivot.position.set(0, -0.27, 0);
  addOutlinedMesh(rightForearmPivot, elbowGeo, outfitMat, outlineMat, 1.06);
  const rightForearmMesh = addOutlinedMesh(rightForearmPivot, forearmGeo, outfitMat, outlineMat, 1.06);
  rightForearmMesh.position.y = -0.12;
  const rightCuff = addOutlinedMesh(rightForearmPivot, cuffGeo, accentTrimMat, outlineMat, 1.08);
  rightCuff.position.y = -0.22;
  const rightHand = addOutlinedMesh(rightForearmPivot, handGeo, skinMat, outlineMat, 1.08);
  rightHand.position.y = -0.28;

  // Detailed stage microphone angled cleanly toward the MC's lips
  const micGroup = new THREE.Group();
  micGroup.position.set(-0.04, -0.28, 0.065);
  micGroup.rotation.set(-Math.PI * 0.12, 0, 0.42);
  addOutlinedMesh(micGroup, micHandleGeo, micMat, outlineMat, 1.12);
  const micGrille = addOutlinedMesh(micGroup, micHeadGeo, micGrilleMat, outlineMat, 1.08);
  micGrille.position.y = 0.135;
  const micRing = new THREE.Mesh(micRingGeo, accentTrimMat);
  micRing.position.y = 0.1;
  micRing.rotation.x = Math.PI / 2;
  micGroup.add(micRing);

  rightForearmPivot.add(micGroup);
  rightArmPivot.add(rightForearmPivot);
  torsoGroup.add(rightArmPivot);

  // Left Expressive Gesture Arm (with true elbow joint)
  const leftArmPivot = new THREE.Group();
  leftArmPivot.position.set(-armX, 0.59, 0);
  addOutlinedMesh(leftArmPivot, shoulderGeo, outfitMat, outlineMat, 1.07);
  const leftUpperMesh = addOutlinedMesh(leftArmPivot, upperArmGeo, outfitMat, outlineMat, 1.06);
  leftUpperMesh.position.y = -0.14;

  const leftForearmPivot = new THREE.Group();
  leftForearmPivot.position.set(0, -0.27, 0);
  addOutlinedMesh(leftForearmPivot, elbowGeo, outfitMat, outlineMat, 1.06);
  const leftForearmMesh = addOutlinedMesh(leftForearmPivot, forearmGeo, outfitMat, outlineMat, 1.06);
  leftForearmMesh.position.y = -0.12;
  const leftCuff = addOutlinedMesh(leftForearmPivot, cuffGeo, accentTrimMat, outlineMat, 1.08);
  leftCuff.position.y = -0.22;
  const leftHand = addOutlinedMesh(leftForearmPivot, handGeo, skinMat, outlineMat, 1.08);
  leftHand.position.y = -0.28;

  leftArmPivot.add(leftForearmPivot);
  torsoGroup.add(leftArmPivot);

  return {
    root,
    bodyPivot,
    torsoGroup,
    headGroup,
    jawGroup,
    upperLip,
    mouthInner,
    leftBrow,
    rightBrow,
    rightArmPivot,
    rightForearmPivot,
    leftArmPivot,
    leftForearmPivot,
    leftLeg,
    rightLeg,
    contactShadow,
    tailPivot,
    earOrAntennaPivot,
    eqBars,
    disposables,
  };
}

function createJudgeScorePaddleTexture(accentHex: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 160;
  canvas.height = 160;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#0D0E14';
  ctx.fillRect(0, 0, 160, 160);
  ctx.strokeStyle = accentHex;
  ctx.lineWidth = 10;
  ctx.strokeRect(8, 8, 144, 144);
  ctx.fillStyle = accentHex;
  ctx.font = 'bold 78px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('10', 80, 78);
  ctx.fillStyle = '#F5F4F1';
  ctx.font = 'bold 20px monospace';
  ctx.fillText('NOTA', 80, 128);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Builds one of the 4 famous-rapper-inspired volumetric 3D Judges behind the VIP Desk:
 * - Sculpted broad layered hip-hop jacket, popped collar, lapels, inner tee & 3D metallic chain
 * - Chiseled 3D head, jawline, sculpted ears, expressive eyes/brows & distinct iconic 3D headgear
 * - Glowing 3D Judge Score Paddle ("10") held in right hand that lifts during hype reactions!
 */
export function buildJudge3D(judge: JudgeDefinition, index: number): JudgeRig3D {
  const disposables: Array<{ dispose: () => void }> = [];
  const root = new THREE.Group();

  const accentPalette = ['#E5A93B', '#DC3838', '#4EC5F1', '#D946EF'];
  const judgeAccent = accentPalette[index % accentPalette.length] || judge.avatarAccent;

  const outlineMat = new THREE.MeshBasicMaterial({
    color: 0x06060a,
    side: THREE.BackSide,
  });
  // Warm realistic skin tone (avoid overly chalky pale wash on Judge 2 under bright spotlight)
  const baseSkinColor = index === 2 ? new THREE.Color('#DEB596') : new THREE.Color(judge.skinTone);
  const skinMat = new THREE.MeshStandardMaterial({
    color: baseSkinColor,
    roughness: 0.52,
    metalness: 0.04,
  });
  const jacketColor =
    index === 0
      ? 0x1b1922
      : index === 1
      ? 0x2c141a
      : index === 2
      ? 0x171e2b
      : 0x2b1433;
  const jacketMat = new THREE.MeshStandardMaterial({
    color: jacketColor,
    roughness: 0.58,
    metalness: 0.18,
  });
  const lapelMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(judgeAccent).multiplyScalar(0.62),
    roughness: 0.34,
    metalness: 0.42,
  });
  const innerShirtMat = new THREE.MeshStandardMaterial({
    color: index === 2 ? 0x242a38 : 0x101117,
    roughness: 0.78,
    metalness: 0.05,
  });
  const goldMat = new THREE.MeshStandardMaterial({
    color: index === 2 ? 0xdbe3ee : 0xf4c44e,
    roughness: 0.2,
    metalness: 0.9,
  });
  const shadesMat = new THREE.MeshStandardMaterial({
    color: 0x090a10,
    roughness: 0.1,
    metalness: 0.88,
  });
  const hairDarkMat = new THREE.MeshStandardMaterial({
    color: index === 3 ? 0x1d1126 : 0x131114,
    roughness: 0.65,
    metalness: 0.12,
  });
  const deskLightMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(judgeAccent),
    emissive: new THREE.Color(judgeAccent),
    emissiveIntensity: 0.55,
    roughness: 0.2,
    metalness: 0.55,
  });
  const paddleTex = createJudgeScorePaddleTexture(judgeAccent);
  const scorePaddleMat = new THREE.MeshStandardMaterial({
    map: paddleTex,
    emissive: new THREE.Color(judgeAccent),
    emissiveIntensity: 0.22,
    roughness: 0.25,
    metalness: 0.35,
  });
  disposables.push(
    outlineMat,
    skinMat,
    jacketMat,
    lapelMat,
    innerShirtMat,
    goldMat,
    shadesMat,
    hairDarkMat,
    deskLightMat,
    paddleTex,
    scorePaddleMat
  );

  const torsoGroup = new THREE.Group();
  const baseY = 0.76;
  torsoGroup.position.set(0, baseY, 0);
  root.add(torsoGroup);

  // Tailored sculpted hip-hop torso + natural shoulders + draped collarbone chain
  const torsoGeo = new THREE.CylinderGeometry(0.26, 0.21, 0.62, 16);
  const shoulderCapGeo = new THREE.SphereGeometry(0.105, 14, 12);
  const chestTeeGeo = new THREE.BoxGeometry(0.14, 0.42, 0.06);
  const lapelGeo = new THREE.BoxGeometry(0.048, 0.34, 0.045);
  const collarGeo = new THREE.TorusGeometry(0.15, 0.036, 10, 20, Math.PI * 1.25);
  const neckGeo = new THREE.CylinderGeometry(0.072, 0.088, 0.16, 14);
  const chainGeo = new THREE.TorusGeometry(0.135, 0.015, 8, 24);
  const medallionGeo = new THREE.CylinderGeometry(0.04, 0.04, 0.014, 16);

  // Smooth anatomical oval head + subtle tapered chin + ears (zero boxy Lego silhouette)
  const headGeo = new THREE.SphereGeometry(0.202, 24, 18);
  const chinGeo = new THREE.SphereGeometry(0.115, 16, 12);
  const earGeo = new THREE.SphereGeometry(0.042, 10, 8);
  const armGeo = new THREE.CapsuleGeometry(0.068, 0.36, 6, 12);
  const cuffGeo = new THREE.CylinderGeometry(0.072, 0.072, 0.055, 12);
  const handGeo = new THREE.SphereGeometry(0.058, 10, 10);
  const eyeWhiteGeo = new THREE.SphereGeometry(0.03, 12, 10);
  const irisGeo = new THREE.SphereGeometry(0.019, 10, 8);
  const pupilGeo = new THREE.SphereGeometry(0.011, 8, 8);
  const glintGeo = new THREE.SphereGeometry(0.006, 6, 6);
  const browGeo = new THREE.BoxGeometry(0.074, 0.018, 0.022);
  const noseGeo = new THREE.ConeGeometry(0.024, 0.066, 10);
  const mouthGeo = new THREE.CapsuleGeometry(0.012, 0.055, 4, 8);

  const eyeWhiteMat = new THREE.MeshStandardMaterial({ color: 0xf8f8f5, roughness: 0.2 });
  const irisMat = new THREE.MeshStandardMaterial({
    color: index === 2 ? 0x3b6380 : 0x3b2820,
    roughness: 0.2,
  });
  const eyeMat = new THREE.MeshStandardMaterial({ color: 0x0b0b10, roughness: 0.12 });
  const glintMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const lipMat = new THREE.MeshStandardMaterial({
    color: index === 3 ? 0xe04286 : baseSkinColor.clone().multiplyScalar(0.62),
    roughness: 0.35,
  });

  disposables.push(
    torsoGeo,
    shoulderCapGeo,
    chestTeeGeo,
    lapelGeo,
    collarGeo,
    neckGeo,
    chainGeo,
    medallionGeo,
    headGeo,
    chinGeo,
    earGeo,
    armGeo,
    cuffGeo,
    handGeo,
    eyeWhiteGeo,
    irisGeo,
    pupilGeo,
    glintGeo,
    browGeo,
    noseGeo,
    mouthGeo,
    eyeWhiteMat,
    irisMat,
    eyeMat,
    glintMat,
    lipMat
  );

  // Main tailored jacket torso
  const torso = addOutlinedMesh(torsoGroup, torsoGeo, jacketMat, outlineMat, 1.05);
  torso.position.y = 0.31;
  torso.scale.set(1.1, 1.0, 0.72);

  // Sculpted rounded shoulders
  [-1, 1].forEach((dir) => {
    const sh = addOutlinedMesh(torsoGroup, shoulderCapGeo, jacketMat, outlineMat, 1.055);
    sh.position.set(dir * 0.27, 0.54, 0.0);
    sh.scale.set(1.08, 0.92, 0.92);
  });

  // Inner dark shirt + sleek V-lapels + popped collar
  const innerTee = new THREE.Mesh(chestTeeGeo, innerShirtMat);
  innerTee.position.set(0, 0.39, 0.16);
  torsoGroup.add(innerTee);

  [-1, 1].forEach((dir) => {
    const lapel = addOutlinedMesh(torsoGroup, lapelGeo, lapelMat, outlineMat, 1.05);
    lapel.position.set(dir * 0.095, 0.43, 0.175);
    lapel.rotation.z = dir * -0.2;
    lapel.rotation.y = dir * 0.2;
  });

  const collar = addOutlinedMesh(torsoGroup, collarGeo, jacketMat, outlineMat, 1.055);
  collar.position.set(0, 0.6, -0.02);
  collar.rotation.x = Math.PI * 0.46;
  collar.rotation.z = -Math.PI * 0.125;

  const neck = addOutlinedMesh(torsoGroup, neckGeo, skinMat, outlineMat, 1.055);
  neck.position.set(0, 0.65, 0.01);

  // Naturally draped 3D gold/silver necklace resting around the collarbone + hanging medallion
  const chain = new THREE.Mesh(chainGeo, goldMat);
  chain.position.set(0, 0.56, 0.075);
  chain.rotation.x = Math.PI * 0.4;
  const medallion = new THREE.Mesh(medallionGeo, goldMat);
  medallion.position.set(0, 0.44, 0.195);
  medallion.rotation.x = Math.PI / 2;
  torsoGroup.add(chain, medallion);

  // Smooth Anatomical 3D Head Group
  const headGroup = new THREE.Group();
  headGroup.position.set(0, 0.85, 0.02);
  const head = addOutlinedMesh(headGroup, headGeo, skinMat, outlineMat, 1.05);
  head.scale.set(0.94, 1.1, 0.96);

  const chin = new THREE.Mesh(chinGeo, skinMat);
  chin.position.set(0, -0.125, 0.04);
  chin.scale.set(0.96, 0.85, 0.9);
  headGroup.add(chin);

  [-1, 1].forEach((dir) => {
    const ear = addOutlinedMesh(headGroup, earGeo, skinMat, outlineMat, 1.06);
    ear.position.set(dir * 0.195, -0.01, -0.01);
    ear.scale.set(0.6, 1.22, 0.82);
  });

  // Expressive sculpted eyes, brows, nose & mouth (100% uncovered & visible!)
  [-1, 1].forEach((dir) => {
    const ex = dir * 0.068;
    const ew = new THREE.Mesh(eyeWhiteGeo, eyeWhiteMat);
    ew.position.set(ex, 0.032, 0.184);
    const ir = new THREE.Mesh(irisGeo, irisMat);
    ir.position.set(ex, 0.032, 0.203);
    const ep = new THREE.Mesh(pupilGeo, eyeMat);
    ep.position.set(ex, 0.032, 0.213);
    const gl = new THREE.Mesh(glintGeo, glintMat);
    gl.position.set(ex + 0.006, 0.04, 0.219);
    const brow = new THREE.Mesh(browGeo, eyeMat);
    brow.position.set(ex, 0.078, 0.198);
    brow.rotation.z = dir * (index === 2 ? -0.15 : -0.06);
    headGroup.add(ew, ir, ep, gl, brow);
  });

  const nose = addOutlinedMesh(headGroup, noseGeo, skinMat, outlineMat, 1.05);
  nose.position.set(0, -0.014, 0.206);
  nose.rotation.x = Math.PI * 0.34;

  const mouth = new THREE.Mesh(mouthGeo, lipMat);
  mouth.position.set(0, -0.088, 0.188);
  mouth.rotation.z = Math.PI / 2;
  headGroup.add(mouth);

  // Bespoke Signature 3D Hair & Iconic Headgear per Judge (cleanly behind/above eyes!)
  if (index === 0) {
    // Judge 0 (Mestre Brown): Iconic 3D Fedora + Gold Hatband + 3D Dark Aviator Shades + Neat Goatee
    const backFadeGeo = new THREE.SphereGeometry(0.205, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.52);
    const backFade = new THREE.Mesh(backFadeGeo, hairDarkMat);
    backFade.position.set(0, 0.03, -0.02);
    headGroup.add(backFade);

    const brimGeo = new THREE.CylinderGeometry(0.32, 0.34, 0.024, 24);
    const hatCrownGeo = new THREE.CylinderGeometry(0.175, 0.215, 0.175, 22);
    const hatBandGeo = new THREE.CylinderGeometry(0.212, 0.218, 0.034, 22);
    const hatMat = new THREE.MeshStandardMaterial({ color: 0x15151c, roughness: 0.62, metalness: 0.16 });
    const brim = addOutlinedMesh(headGroup, brimGeo, hatMat, outlineMat, 1.04);
    brim.position.set(0, 0.155, 0.005);
    const crown = addOutlinedMesh(headGroup, hatCrownGeo, hatMat, outlineMat, 1.05);
    crown.position.set(0, 0.245, 0.0);
    const band = new THREE.Mesh(hatBandGeo, goldMat);
    band.position.set(0, 0.178, 0.0);

    const lensGeo = new THREE.BoxGeometry(0.108, 0.062, 0.03);
    const bridgeGeo = new THREE.BoxGeometry(0.042, 0.014, 0.018);
    const lensL = addOutlinedMesh(headGroup, lensGeo, shadesMat, outlineMat, 1.05);
    lensL.position.set(-0.072, 0.035, 0.212);
    const lensR = addOutlinedMesh(headGroup, lensGeo, shadesMat, outlineMat, 1.05);
    lensR.position.set(0.072, 0.035, 0.212);
    const bridge = new THREE.Mesh(bridgeGeo, goldMat);
    bridge.position.set(0, 0.044, 0.218);

    const goateeGeo = new THREE.BoxGeometry(0.082, 0.055, 0.036);
    const goatee = new THREE.Mesh(goateeGeo, eyeMat);
    goatee.position.set(0, -0.132, 0.178);
    headGroup.add(brim, crown, band, bridge, goatee);
    disposables.push(backFadeGeo, brimGeo, hatCrownGeo, hatBandGeo, hatMat, lensGeo, bridgeGeo, goateeGeo);
  } else if (index === 1) {
    // Judge 1 (K-Dot): Sculpted 3D Dreads along sides/back + Royal 3D Gold Crown + Neck Headphones
    const dreadGeo = new THREE.CapsuleGeometry(0.024, 0.16, 4, 8);
    for (let d = 0; d < 10; d += 1) {
      const ang = Math.PI * 0.18 + (d / 9) * Math.PI * 1.64; // Keeps front forehead 100% open!
      const dread = addOutlinedMesh(headGroup, dreadGeo, hairDarkMat, outlineMat, 1.06);
      dread.position.set(Math.sin(ang) * 0.195, 0.04, -Math.cos(ang) * 0.185);
      dread.rotation.z = Math.sin(ang) * 0.18;
    }
    const crownBaseGeo = new THREE.CylinderGeometry(0.195, 0.205, 0.062, 22);
    const spikeGeo = new THREE.ConeGeometry(0.036, 0.125, 6);
    const crownBase = addOutlinedMesh(headGroup, crownBaseGeo, goldMat, outlineMat, 1.05);
    crownBase.position.set(0, 0.185, 0.0);
    for (let s = 0; s < 6; s += 1) {
      const ang = (s / 6) * Math.PI * 2;
      const spike = addOutlinedMesh(headGroup, spikeGeo, goldMat, outlineMat, 1.06);
      spike.position.set(Math.cos(ang) * 0.178, 0.26, Math.sin(ang) * 0.178);
      spike.rotation.z = -Math.cos(ang) * 0.14;
      spike.rotation.x = Math.sin(ang) * 0.14;
    }
    const cupGeo = new THREE.CylinderGeometry(0.056, 0.056, 0.042, 14);
    const cupMat = new THREE.MeshStandardMaterial({ color: 0x1a1a22, roughness: 0.3, metalness: 0.7 });
    [-1, 1].forEach((dir) => {
      const cup = addOutlinedMesh(torsoGroup, cupGeo, cupMat, outlineMat, 1.06);
      cup.position.set(dir * 0.145, 0.59, 0.11);
      cup.rotation.z = Math.PI / 2;
    });
    disposables.push(dreadGeo, crownBaseGeo, spikeGeo, cupGeo, cupMat);
  } else if (index === 2) {
    // Judge 2 (Slim Marshall): Clean Sculpted 3D Street Cap (sitting above brows!) + Raised Hoodie Rim
    const capDomeGeo = new THREE.SphereGeometry(0.214, 20, 14, 0, Math.PI * 2, 0, Math.PI * 0.48);
    const capBrimGeo = new THREE.BoxGeometry(0.24, 0.02, 0.16);
    const capMat = new THREE.MeshStandardMaterial({ color: 0x141824, roughness: 0.58, metalness: 0.22 });
    const capTrimGeo = new THREE.TorusGeometry(0.21, 0.012, 8, 22);
    const capDome = addOutlinedMesh(headGroup, capDomeGeo, capMat, outlineMat, 1.05);
    capDome.position.set(0, 0.088, 0.0);
    const capTrim = new THREE.Mesh(capTrimGeo, lapelMat);
    capTrim.position.set(0, 0.095, 0.0);
    capTrim.rotation.x = Math.PI / 2;
    const capBrim = addOutlinedMesh(headGroup, capBrimGeo, capMat, outlineMat, 1.05);
    capBrim.position.set(0, 0.125, 0.2);
    capBrim.rotation.x = -0.06;
    headGroup.add(capTrim);

    const hoodArcGeo = new THREE.TorusGeometry(0.23, 0.052, 10, 20, Math.PI * 1.15);
    const hoodArc = addOutlinedMesh(torsoGroup, hoodArcGeo, jacketMat, outlineMat, 1.05);
    hoodArc.position.set(0, 0.64, -0.05);
    hoodArc.rotation.x = 0.55;
    hoodArc.rotation.z = -Math.PI * 0.075;
    disposables.push(capDomeGeo, capBrimGeo, capMat, capTrimGeo, hoodArcGeo);
  } else {
    // Judge 3 (Queen Onika): Sculpted Glamorous Side/Back Hair Waves (eyes 100% open!) + Gold Tiara + Hoops
    const crownHairGeo = new THREE.SphereGeometry(0.218, 20, 14, 0, Math.PI * 2, 0, Math.PI * 0.44);
    const crownHair = addOutlinedMesh(headGroup, crownHairGeo, hairDarkMat, outlineMat, 1.05);
    crownHair.position.set(0, 0.075, -0.025);

    const sideWaveGeo = new THREE.CapsuleGeometry(0.068, 0.26, 6, 12);
    [-1, 1].forEach((dir) => {
      const wave = addOutlinedMesh(headGroup, sideWaveGeo, hairDarkMat, outlineMat, 1.05);
      wave.position.set(dir * 0.195, -0.065, -0.04);
      wave.rotation.z = dir * -0.14;
    });
    const backHairGeo = new THREE.CylinderGeometry(0.18, 0.22, 0.34, 14);
    const backHair = addOutlinedMesh(headGroup, backHairGeo, hairDarkMat, outlineMat, 1.05);
    backHair.position.set(0, -0.05, -0.11);

    const tiaraGeo = new THREE.TorusGeometry(0.185, 0.017, 8, 24, Math.PI);
    const gemGeo = new THREE.OctahedronGeometry(0.048, 0);
    const gemMat = new THREE.MeshStandardMaterial({
      color: 0xf472b6,
      emissive: 0xd946ef,
      emissiveIntensity: 0.72,
      roughness: 0.15,
      metalness: 0.7,
    });
    const tiara = new THREE.Mesh(tiaraGeo, goldMat);
    tiara.position.set(0, 0.18, 0.06);
    tiara.rotation.x = -0.28;
    const gem = new THREE.Mesh(gemGeo, gemMat);
    gem.position.set(0, 0.245, 0.13);
    headGroup.add(tiara, gem);

    const hoopGeo = new THREE.TorusGeometry(0.058, 0.011, 8, 18);
    [-1, 1].forEach((dir) => {
      const hoop = new THREE.Mesh(hoopGeo, goldMat);
      hoop.position.set(dir * 0.215, -0.068, 0.04);
      hoop.rotation.y = Math.PI / 2;
      headGroup.add(hoop);
    });
    disposables.push(crownHairGeo, sideWaveGeo, backHairGeo, tiaraGeo, gemGeo, gemMat, hoopGeo);
  }

  torsoGroup.add(headGroup);

  // Left Arm (expressive gesture arm)
  const leftArmPivot = new THREE.Group();
  leftArmPivot.position.set(-0.32, 0.51, 0.02);
  const lArm = addOutlinedMesh(leftArmPivot, armGeo, jacketMat, outlineMat, 1.055);
  lArm.position.y = -0.18;
  const lCuff = new THREE.Mesh(cuffGeo, lapelMat);
  lCuff.position.y = -0.34;
  const lHand = addOutlinedMesh(leftArmPivot, handGeo, skinMat, outlineMat, 1.06);
  lHand.position.y = -0.4;
  leftArmPivot.add(lCuff);

  // Right Arm (holds real 3D Illuminated Judge Score Paddle!)
  const rightArmPivot = new THREE.Group();
  rightArmPivot.position.set(0.32, 0.51, 0.02);
  const rArm = addOutlinedMesh(rightArmPivot, armGeo, jacketMat, outlineMat, 1.055);
  rArm.position.y = -0.18;
  const rCuff = new THREE.Mesh(cuffGeo, lapelMat);
  rCuff.position.y = -0.34;
  const rHand = addOutlinedMesh(rightArmPivot, handGeo, skinMat, outlineMat, 1.06);
  rHand.position.y = -0.4;
  rightArmPivot.add(rCuff);

  // 3D Score Paddle attached to right hand (rotates forward cleanly when arm lifts)
  const paddleGroup = new THREE.Group();
  paddleGroup.position.set(0.02, -0.42, 0.08);
  paddleGroup.rotation.x = Math.PI * 0.42;
  const handleGeo = new THREE.CylinderGeometry(0.016, 0.018, 0.18, 8);
  const paddleBoardGeo = new THREE.BoxGeometry(0.24, 0.24, 0.024);
  const handleMesh = new THREE.Mesh(handleGeo, goldMat);
  handleMesh.position.y = 0.05;
  const paddleMesh = addOutlinedMesh(paddleGroup, paddleBoardGeo, scorePaddleMat, outlineMat, 1.05);
  paddleMesh.position.y = 0.24;
  paddleGroup.add(handleMesh);
  rightArmPivot.add(paddleGroup);
  disposables.push(handleGeo, paddleBoardGeo);

  torsoGroup.add(leftArmPivot, rightArmPivot);

  return {
    root,
    torsoGroup,
    headGroup,
    leftArmPivot,
    rightArmPivot,
    deskLightMat,
    scorePaddleMat,
    baseY,
    disposables,
  };
}
