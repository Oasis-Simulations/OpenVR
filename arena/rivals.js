import * as T from 'three'
import { rig, limb, fabric, metal, rubber, lens, shade } from './actor-rig.js'

const ink = 0x171a1b, slate = 0x34393a, steel = 0x646a6a, tape = 0xd4322c, thread = 0xd8d5c8
const uniforms = [
  { name: 'Circuit', coat: 0x9c855e, armor: 0x635744, straps: 0x877352, pants: 0x76694f, glass: 0xc15d27 },
  { name: 'Kite', coat: 0xb1b9ba, armor: 0x535e63, straps: 0x889096, pants: 0x69757a, glass: 0x496574 },
  { name: 'Bastion', coat: 0x525c4c, armor: 0x323a33, straps: 0x717656, pants: 0x4b5144, glass: 0x4c5655 },
  { name: 'Vesper', coat: 0x4e555e, armor: 0x2b3037, straps: 0x555c65, pants: 0x464856, glass: 0xab482c },
]
const v = (x, y, z) => new T.Vector3(x, y, z)
const sides = [-1, 1]

function headgear({ loft, oval, box, pad, rod }, id, { coat, armor, straps, glass }) {
  const mask = id === 1 ? 0x353e43 : 0x232527
  // Balaclava, jaw and nose under a curved wraparound goggle lens.
  loft(mask, [[-.14,.045,.044,.024],[-.12,.060,.080,.020],[-.087,.075,.090,.009],
    [-.050,.080,.096],[-.012,.084,.092],[.064,.082,.091],[.104,.054,.057]], .88)
  loft(id === 1 ? armor : slate, [[-.135,.037,.030,.064,0,.55],[-.109,.067,.055,.053],
    [-.073,.078,.057,.059],[-.048,.077,.049,.071],[-.021,.046,.026,.088],[-.012,.016,.016,.099]], .86)
  for (const side of sides) {
    for (let i = 0; i < 3; i++) {
      const x = side * (.025 + .012 * i)
      box(ink, x,-.079,.115 - .006 * i,.005,.027,.006, .16,side * .45,-side * .24)
    }
    rod(ink, [side*.067,-.075,.060], [side*.087,.005,-.019], .009)
  }
  const lower = id === 2 ? -.049 : -.030
  loft(ink, [[lower-.009,.075,.038,.061],[lower,.095,.063,.055],[.036,.097,.067,.052],[.048,.082,.046,.060]], .7, rubber, 16)
  loft(glass, [[lower,.074,.039,.071,0,.45],[lower+.006,.091,.063,.060,0,.68],
    [.005,.094,.073,.054],[.029,.091,.069,.052],[.037,.089,.060,.051]], .79, lens, 20)
  if (id !== 2) rod(ink, [0,-.031,.119], [0,-.010,.124], .016,.005)
  if (id === 1) {
    // Arctic shell drawn over a low-profile helmet. Keep the opening clear.
    loft(coat, [[-.168,.129,.103,-.041],[-.108,.125,.116,-.033],[-.031,.115,.130,-.030],
      [.079,.114,.133,-.008],[.112,.097,.111,-.008],[.142,.046,.062,-.014]], .96, fabric)
    for (const s of sides) {
      loft(coat, [[-.155,.032,.056,.020,s*.10],[-.094,.026,.060,.036,s*.103],
        [.025,.019,.052,.041,s*.097],[.081,.025,.056,.032,s*.082]], .81, fabric)
    }
  } else if (id === 3) {
    loft(0x352e30, [[.028,.092,.106],[.073,.098,.111],[.109,.073,.086],[.127,.044,.052]], .98)
    loft(0x50464a, [[.028,.102,.117],[.036,.103,.119],[.076,.102,.116],[.081,.095,.114]], .96)
    pad(ink, 0,.055,.117,.062,.033,.01)
    box(tape, 0,.055,.123,.042,.013,.002)
  } else {
    loft(ink, [[.012,.104,.120,-.014],[.037,.114,.139,-.003],[.063,.111,.127,-.008]], .91)
    loft(armor, [[.036,.113,.144,-.002,0,.73],[.064,.116,.141,-.006],
      [.106,.095,.110,-.009],[.135,.057,.071,-.012],[.144,.024,.035,-.012]], .94, fabric, 20)
    // Helmet mount, release catch and light rails.
    box(ink, 0,.082,.124,.066,.075,.016,-.46)
    box(steel,0,.078,.135,.036,.041,.011,-.46,0,0,metal)
    box(ink,0,.082,.143,.024,.022,.009,-.46)
    for (const s of sides) {
      box(slate,s*.106,.072,-.007,.016,.028,.121,0,0,s*.27)
      for (let i = 0; i < 5; i++) box(ink,s*.113,.071,-.051+.02*i,.006,.014,.01)
      rod(straps, [s*.045,.13,-.07], [s*.056,.089,.095], .007)
    }
    if (id === 2) {
      box(ink,-.101,.075,.017,.061,.034,.125)
      rod(slate, [-.139,.074,-.053], [-.139,.074,.105], .018)
      rod(steel, [-.139,.074,.101], [-.139,.074,.11], .015)
    }
  }
  if (id !== 1) for (const s of sides) {
    oval(ink,s*.095,-.015,-.019,.033,.061,.045)
    oval(armor,s*.111,-.015,-.020,.025,.048,.037)
    box(slate,s*.133,-.016,-.021,.008,.051,.027)
    rod(steel,[s*.134,-.017,-.011],[s*.108,.081,-.048],.003)
  }
  if (id !== 1) {
    rod(ink,[-.119,-.036,.001],[-.103,-.093,.088],.004)
    rod(ink,[-.103,-.093,.088],[-.037,-.096,.127],.004)
    rod(slate,[-.047,-.096,.122],[-.020,-.096,.131],.011)
  }
}

function carrier({ loft, box, pad, rod }, id, { coat, armor, straps }) {
  const width = id === 2 ? .017 : id === 1 ? -.012 : 0
  loft(coat, [[-.055,.166,.117],[.053,.174,.119],[.122,.162,.116,.004,0,.67],
    [.141,.169,.120,.004,0,1,.012],[.192,.151,.119],[.364,.188+width,.130],
    [.48,.202+width,.12],[.53,.196+width,.102],[.563,.136,.089],[.584,.075,.068]], .92, fabric)
  // Plate carrier and waist belt with removable pouches.
  loft(armor, [[.14,.146,.113],[.166,.176,.13],[.296,.185+width,.148],[.42,.171+width,.144],
    [.51,.148,.133],[.54,.115,.115]], .67)
  for (const s of sides) {
    const x = s * (.177 + width)
    pad(shade(armor,.76),x,.304,0,.036,.222,.197)
    for (let i=0; i<5; i++) {
      box(straps,x+s*.016,.229+i*.037,0,.016,.021,.187)
    }
    box(armor,x+s*.026,.304,.021,.011,.193,.029)
  }
  loft(ink, [[.025,.174,.136],[.088,.181,.131]], .73)
  pad(steel,0,.056,.137,.083,.051,.014,metal)
  box(slate,0,.056,.145,.058,.029,.008)
  pad(shade(armor,1.21),0,.346,.126,.259,.276,.063)
  for (let j = 0; j < 3; j++) {
    box(straps,0,.336+j*.037,.159,.238,.021,.008)
    for (let k = -3; k < 4; k++) box(armor,k*.034,.336+j*.037,.164,.006,.023,.004)
  }
  // Individual magazine covers and pull tabs.
  for (let i = -1; i <= 1; i++) {
    const x = i*.082
    pad(ink,x,.271,.165,.066,.155,.034)
    pad(armor,x,.228,.172,.079,.133,.069)
    pad(straps,x,.270,.191,.077,.054,.039)
    box(ink,x,.275,.214,.018,.048,.006)
    box(steel,x,.257,.217,.021,.015,.005)
    box(straps,x,.203,.207,.073,.013,.004)
  }
  for (const s of sides) {
    box(straps, s*.117,.457,.113,.06,.184,.03,-.28,0,-s*.26)
    box(ink,s*.122,.452,.13,.057,.035,.017,-.28,0,-s*.26)
    box(steel,s*.123,.455,.142,.033,.018,.009,-.28,0,-s*.26)
    box(armor,s*.135,.557,.003,.067,.026,.201,0,0,-s*.18)
    pad(armor,s*.126,.059,.107,.073,.109,.062)
    pad(straps,s*.126,.085,.125,.075,.043,.035)
    pad(ink,s*.185,.083,.007,.058,.147,.102)
    box(straps,s*.198,.07,.009,.034,.025,.104)
  }
  // Collar, neck seal, folded scarf and radio.
  loft(ink, [[.525,.083,.084],[.616,.065,.061,.032],[.68,.086,.073,.029]], 1)
  loft(id === 0 ? 0x963b29 : straps, [[.494,.107,.090,.027],[.52,.126,.115,.02,0,.78,.009],
    [.552,.101,.102,.014,0,.59,-.012],[.572,.117,.105,.012,0,1,-.008],[.609,.101,.087,.008,0,.92,.013]], .88)
  pad(ink,.146,.358,.137,.056,.104,.047)
  rod(ink,[.165,.405,.142],[.191,.535,.117],.005)
  for (let i=0; i<4; i++) box(steel,.146,.353+i*.010,.162,.039,.003,.003)
  pad(armor,0,.345,-.145,.26,.336,.114)
  pad(straps,0,.331,-.199,.206,.204,.066)
  box(ink,0,.423,-.235,.144,.048,.009)
  box(tape,0,.423,-.241,.103,.024,.004)
  if (id === 2) {
    for (const s of sides) {
      rod(ink,[s*.15,.18,-.196],[s*.15,.481,-.196],.049)
      rod(straps,[s*.15,.354,-.196],[s*.15,.38,-.196],.051)
    }
  }
}

function leg(part, pelvis, s, { pants, armor, straps }) {
  const hip = part(pelvis, s*.094)
  const knee = part(hip,0,-.445), ankle = part(knee,0,-.43)
  hip.loft(pants, [[-.466,.067,.071],[-.422,.078,.078],[-.377,.078,.082,.007,0,.76,.007],
    [-.356,.087,.092,.003,0,1,-.01],[-.332,.084,.086,0,0,.62,.009],[-.304,.091,.097,.008],
    [-.216,.094,.111,.007],[-.135,.101,.114,.005],[-.041,.098,.112],[.023,.084,.094]], .94, fabric)
  hip.loft(ink, [[-.204,.105,.118,.006],[-.169,.106,.122,.006]], .83)
  hip.pad(armor,s*.084,-.196,.004,.080,.179,.146)
  hip.pad(straps,s*.103,-.153,.006,.052,.070,.149)
  hip.box(ink,s*.125,-.23,.052,.009,.06,.017)
  knee.oval(pants,0,0,0,.074,.087,.081,fabric)
  knee.loft(pants, [[-.39,.061,.060],[-.322,.066,.071,-.007],[-.287,.08,.081,-.009,0,.8,.013],
    [-.26,.067,.071,-.010,0,.49,-.009],[-.24,.079,.081,-.017,0,1,-.013],[-.171,.079,.084,-.013],
    [-.119,.074,.081,-.007],[-.095,.077,.076,0,0,.7,.013],[-.056,.071,.073]], .91, fabric)
  knee.loft(ink,[[-.163,.08,.086,-.012],[-.136,.081,.087,-.013]],.94)
  knee.loft(armor,[[-.125,.047,.022,.071],[-.078,.070,.039,.067],[.012,.073,.041,.065],[.063,.052,.024,.061]], .68)
  knee.loft(slate,[[-.082,.039,.022,.096],[-.056,.056,.026,.09],[.003,.055,.027,.087],[.031,.042,.022,.082]], .68)
  for (let i = 0; i < 3; i++) knee.box(ink,0,-.025-i*.015,.117,.075,.006,.005)
  // Ankle cuff, heel counter, toe box, inset sole, laces and tread.
  ankle.loft(ink,[[-.063,.063,.137,.056],[-.023,.062,.132,.047],[.019,.06,.090,.009],
    [.064,.061,.071,-.006],[.100,.065,.074,-.005],[.117,.068,.072]], .74)
  ankle.loft(slate,[[-.09,.062,.132,.056],[-.078,.067,.14,.056],[-.055,.065,.138,.056]], .64)
  ankle.loft(slate,[[.067,.069,.081,-.003],[.113,.074,.084,-.002],[.129,.075,.086]],.91)
  ankle.loft(armor,[[-.045,.062,.068,.119],[-.016,.06,.062,.119],[.001,.048,.042,.114]], .73)
  for (let i=0; i<5; i++) {
    ankle.box(slate,0,.015+i*.018,.086-i*.006,.087,.008,.009,.18,0,i%2?.1:-.1)
    ankle.box(ink,0,-.088,-.044+i*.047,.108,.01,.028)
  }
  const solve = limb(hip.bone,knee.bone,ankle.bone,.445,.43)
  const target = v(), pole = v(), foot = new T.Quaternion(), euler = new T.Euler()
  const world = v()
  let ground
  function plan(phase, walk, height, duck, side, fall, actor, hipOffset, surface) {
    const lift = Math.max(0, s*Math.cos(phase))
    const stride = s*Math.sin(phase)*(.222-.117*duck)*walk
    const stagger = s*(.116-.024*duck)*(1-walk*(1-duck)*(1-Math.abs(side)*.8))
    target.set(s*(.157+.045*duck+.16*fall) + side*stride*.40,
      .093 + lift*(.117-.065*duck)*walk - height, stagger + stride*(1-Math.abs(side)*.85) + fall*.59)
    let rise = 0
    if (surface) {
      world.copy(target).add(hipOffset).applyQuaternion(actor.quaternion).add(actor.position)
      rise = T.MathUtils.clamp((surface(world.x,world.z) ?? actor.position.y) - actor.position.y, -.23, .23)
      target.y += rise + lift*.077*walk
    }
    pole.set(s*(.19+.40*duck),0,1)
    const kneel = s < 0 ? T.MathUtils.smoothstep(duck,.68,1) * (1-fall) : 0
    target.y += kneel*.086
    foot.setFromEuler(euler.set(-fall*1.38 - walk*lift*.26 + kneel*.52, s*(.158+.19*duck), 0))
    ground = .105-height+Math.min(0,rise)
    const horizontalSq = (target.x - hip.bone.position.x) ** 2 + target.z ** 2
    const reach = Math.sqrt(Math.max(0, .874 ** 2 - horizontalSq))
    return surface ? T.MathUtils.clamp(-target.y-reach,0,.16) : 0
  }
  function plant(drop) {
    target.y += drop
    solve(target,pole,foot,ground + drop)
  }
  ankle.bone.name = s < 0 ? 'rightFoot' : 'leftFoot'
  return { plan, plant }
}

function arm(part, torso, s, { coat, armor, straps }, id) {
  const support = s === 1
  const shoulder = part(torso,s*.199,.51,0)
  const elbow = part(shoulder,0,-.303)
  const glove = part(elbow,0,-.288)
  shoulder.loft(coat,[[-.326,.058,.064],[-.297,.069,.068],[-.261,.069,.076,0,0,.65,.011],
    [-.241,.074,.082,0,0,1,-.007],[-.212,.079,.076,0,0,.63,.009],[-.178,.08,.084],
    [-.105,.086,.093],[-.041,.093,.102],[.017,.091,.093],[.050,.072,.074],[.065,.035,.036]], .97, fabric)
  shoulder.loft(tape,[[-.169,.083,.088],[-.129,.089,.094]],.96)
  shoulder.pad(armor,0,-.052,-.079,.111,.115,.052)
  shoulder.pad(ink,0,-.046,-.102,.089,.068,.016)
  for (let i = 0; i <= id; i++) shoulder.box(thread,(i-id*.5)*.014,-.046,-.112,.009,.037,.003,0,0,-.22)
  if (id===2) shoulder.loft(armor,[[-.107,.102,.108],[-.046,.116,.115],[.041,.102,.107],[.083,.051,.067]],.76)
  elbow.oval(slate,0,-.006,0,.070,.078,.076)
  elbow.loft(coat,[[-.262,.046,.045],[-.218,.051,.057],[-.173,.069,.066,0,0,.89,-.008],
    [-.149,.062,.065,0,0,.54,.012],[-.127,.075,.073,0,0,1,.011],[-.095,.065,.069,0,0,.57,-.009],
    [-.063,.077,.077,0,0,1,-.007],[-.029,.070,.074],[.005,.062,.063]], .93, fabric)
  elbow.loft(straps,[[-.245,.053,.051],[-.191,.061,.063]],.82)
  elbow.loft(ink,[[-.271,.047,.049],[-.247,.050,.052],[-.235,.055,.056]],.96)
  glove.oval(ink,s*.011,-.008,0,.047,.048,.059)
  glove.oval(slate,s*.037,-.006,.009,.023,.043,.046)
  for (let i=0; i<4; i++) {
    if (support) glove.rod(ink,[-.03,-.012,i*.019-.025],[-.031,.04,i*.019-.025],.010)
    else glove.rod(ink,[.028,.026-i*.019,.029],[-.019,.026-i*.019,.032],.011)
  }
  glove.rod(slate,[s*.042,.023,-.029],[s*.031,.035,.036],.014)
  const solve = limb(shoulder.bone, elbow.bone, glove.bone,.303,.288)
  const handle = support ? v(.016,-.047,.384) : v(0,-.072,.207)
  const target = v(), pole = v(), guard = v(.017,.723,.212)
  const q = new T.Quaternion(), twist = new T.Quaternion(), euler = new T.Euler()
  return (rifle, blind, fall) => {
    target.copy(handle).applyQuaternion(rifle.quaternion).add(rifle.position)
    q.copy(rifle.quaternion)
    if (support) {
      target.lerp(guard,blind*(1-fall))
      q.multiply(twist.setFromEuler(euler.set(-1.25*blind, .48*blind, .88*blind)))
    }
    pole.set(s*(support ? .38 : .64),-1,-.09)
    solve(target,pole,q)
  }
}

function carbine({ box, pad, rod }, id) {
  const barrel = [.716,.805,.695,.668][id]
  const body = id === 0 ? 0x625a49 : 0x353d40
  pad(ink,0,-.018,.016,.048,.125,.053)
  box(slate,0,.002,.098,.045,.059,.158)
  box(ink,0,-.026,.073,.038,.028,.103,.49)
  pad(body,0,0,.236,.067,.091,.204,metal)
  box(slate,0,-.074,.197,.039,.101,.054,.19)
  box(ink,0,-.12,.292,.039,.18,.07,-.21)
  box(slate,0,-.209,.311,.042,.018,.076,-.21)
  box(ink,0,.051,.251,.044,.014,.215)
  pad(body,0,0,.436,.064,.071,.235,metal)
  for (const s of sides) {
    box(ink,s*.035,.018,.436,.006,.013,.199)
    for (let j=0; j<7; j++) box(ink,s*.034,-.011,.352+.029*j,.007,.021,.013)
  }
  for (let j=0; j<8; j++) box(slate,0,.04,.35+.022*j,.052,.011,.011)
  box(ink,0,.068,.213,.045,.037,.077)
  rod(ink,[0,.086,.126],[0,.086,.275],.029)
  rod(slate,[0,.086,.239],[0,.086,.292],.035)
  rod(0xa74a2d,[0,.086,.292],[0,.086,.294],.026,.026,12,lens)
  box(ink,0,.062,.51,.017,.076,.019)
  rod(ink,[0,0,.51],[0,0,barrel],.016)
  rod(steel,[0,0,.559],[0,0,.58],.022)
  rod(ink,[0,0,id === 1 ? .60 : barrel-.071],[0,0,barrel],id === 1 ? .027 : .022)
  rod(slate,[0,0,barrel],[0,0,barrel+.005],.017)
  rod(0x101116,[0,0,barrel+.005],[0,0,barrel+.007],.009)
  return barrel
}

function contactShadow() {
  const geometry = new T.RingGeometry(0, 1, 20, 4)
  const p = geometry.attributes.position
  const rgba = []
  for (let i = 0; i < p.count; i++) {
    const r = Math.hypot(p.getX(i), p.getY(i))
    rgba.push(.012,.007,.052, .48 * (1 - r * r) ** 2)
  }
  geometry.setAttribute('color', new T.Float32BufferAttribute(rgba, 4))
  geometry.rotateX(-Math.PI / 2)
  const mesh = new T.Mesh(geometry, new T.MeshBasicMaterial({
    vertexColors: true, transparent: true, depthWrite: false,
  }))
  mesh.position.y = .008
  return mesh
}

export function createRival(index) {
  const id = index % uniforms.length, uniform = uniforms[id]
  const group = new T.Group()
  group.name = uniform.name
  const { part, skin } = rig()
  const pelvis = part(null,0,.937,0)
  const torso = part(pelvis)
  const head = part(torso,-.054,.733,.04)
  const rifle = part(torso,-.098,.516,.083)
  head.bone.name = 'head'
  rifle.bone.name = 'rifle'
  headgear(head,id,uniform)
  carrier(torso,id,uniform)
  const legs = sides.map(s => leg(part,pelvis,s,uniform))
  const arms = sides.map(s => arm(part,torso,s,uniform,id))
  const barrel = carbine(rifle,id)
  const flash = new T.Mesh(new T.OctahedronGeometry(1), new T.MeshBasicMaterial({ color: 0xffdc8d }))
  flash.position.z = barrel + .078
  rifle.bone.add(flash)
  const body = skin(), shadow = contactShadow()
  group.add(body,shadow)
  const { smoothstep, lerp, clamp } = T.MathUtils

  function update(seconds, walk = 0, fire = 0, blind = 0, death = 0, duck = 0, strafe = 0, flinch = 0, elevation = 0, surface) {
    const phase = seconds * 9.9 + index * 2.2
    const breath = Math.sin(seconds * 2.63 + index * 1.8)
    const fall = smoothstep(death,0,.85)
    const stride = clamp(walk,0,1) * (1-fall)
    const side = clamp(strafe,-1,1)
    const hit = fire * (1-blind) * (1-fall)
    const lateral = Math.sin(phase) * stride
    const aim = clamp(elevation,-.86,.86) * (1-blind) * (1-fall) * (1-smoothstep(duck,.94,1.36))
    // A full kneel brings the head to .985m. For low cover the legs have no
    // more travel, so fold at the waist while keeping the head above its anchor.
    const kneel = clamp(duck,0,1), tuck = clamp(duck - 1,0,.4)
    const fold = Math.acos((.698 - .68*tuck)/.734) - .315
    const pitch = lerp(.078 + .182*kneel + fold + .079*stride - blind*.17 - .17*flinch - .24*aim,-1.50,fall)
    const height = lerp(.937 - .65*kneel + breath*.003 - stride*(.025+.023*Math.cos(phase*2)), .153,fall)
    const z = lerp(.015 - .733*Math.sin(.078+.182*kneel+fold),-.04,fall)
    pelvis.bone.position.set(lateral*.014,height,z)
    // The lower tread sets the reachable hip height before either leg solves.
    let drop = 0
    for (const leg of legs) {
      drop = Math.max(drop,leg.plan(phase,stride,height,kneel,side,fall,group,pelvis.bone.position,surface))
    }
    pelvis.bone.position.y -= drop
    for (const leg of legs) leg.plant(drop)
    torso.bone.rotation.set(pitch,.043*lateral + flinch*.19,-.032*lateral - .055*side*stride + blind*.15 + fall*.35)
    head.bone.position.x = -.054+.02*stride
    head.bone.rotation.set(lerp(.105 - aim*.72 - pitch*.72 - hit*.058 - blind*.41 - flinch*.1,.27,fall),
      -.63*blind + .046*breath, -.051 - blind*.17 + fall*.38)
    // Both hands follow their grip points under recoil. Raise the support arm
    // over the eyes while blinded and lower the muzzle to a guarded posture.
    rifle.bone.position.set(-.098,.543+.005*breath,.083 - hit*.031)
    const guard = blind*(.73-.41*kneel) + tuck*.47
    const dip = lerp(-aim - .089*hit + .004*breath + stride*.094 + guard + .19*flinch,-.07,fall)
    rifle.bone.rotation.set(dip - pitch,lerp(.015 - .021*lateral - 1.8*tuck,.78,fall),-.029 - .10*stride - blind*.39)
    for (const solve of arms) solve(rifle.bone,blind,fall)
    flash.visible = hit > .08
    flash.scale.set(.062*hit,.052*hit,.134*hit)
    flash.rotation.z = seconds * 69
    body.material.emissive.setRGB(.038*blind + .047*hit, .022*blind + .023*hit, .011*blind)
    shadow.position.z = z + kneel*.067
    shadow.scale.set(.43 + fall*.17 + .23*kneel,1,.328 + fall*.78 + .19*kneel)
    shadow.material.opacity = 1 - smoothstep(death,.74,1)
  }
  update(0)
  return { group, update }
}
