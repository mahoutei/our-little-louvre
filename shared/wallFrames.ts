// Free wall spans between architectural obstacles. Existing anchors never move.
// Side walls use the same eye level and orientation as their model anchors.
export type WallMount = { area: number; anchor: string; reference: string; z?: number; x?: number; yaw?: number };

export const wallMounts: WallMount[] = [
  { area:-4, anchor:'EXHIBIT_04', reference:'EXHIBIT_04' },
  ...[0,-3.1,3.1].map((x,i)=>({area:-4,anchor:'ENTRY_'+i,reference:'EXHIBIT_02',x,z:6.82,yaw:Math.PI})),
  { area:-1, anchor:'MILESTONE_END', reference:'EXHIBIT_11', z:-21 },
  { area:-2, anchor:'EXHIBIT_08', reference:'EXHIBIT_08' },
  { area:-2, anchor:'EXHIBIT_12', reference:'EXHIBIT_12' },
];

// Bisect the widest available gap, leaving at least 40 cm between frame edges.
// The two endpoints include the clearance at each return wall.
for (const {area, reference, bounds} of [
  {area:-3,reference:'EXHIBIT_01',bounds:[-11.55,-6.45,1.15,5.65]},
  {area:-2,reference:'EXHIBIT_06',bounds:[-19.9,-17.64,-14.52,-10.45,-8.13,-5.95]},
]) {
  for (let i=0;;i++) {
    let gap=0, at=0;
    for (let j=1;j<bounds.length;j++) {
      if (bounds[j]-bounds[j-1]>gap) {gap=bounds[j]-bounds[j-1];at=j;}
    }
    if (gap < 2*(1.66+.4)) break;
    const z=bounds[at-1]+gap/2;
    bounds.splice(at,0,z);
    wallMounts.push({area,reference,anchor:reference+'_EXTRA_'+i,z});
  }
}

const originalWalls: Record<number,number[]> = {[-4]:[2,3],[-3]:[1,7],[-2]:[6,10],[-1]:[5,9,11]};

export function nextWallMount(area:number, anchors: readonly (string|null)[]) {
  for (const number of originalWalls[area] ?? []) {
    const anchor='EXHIBIT_'+String(number).padStart(2,'0');
    if (!anchors.includes(anchor)) return {area,anchor,reference:anchor};
  }
  return wallMounts.find(mount=>mount.area===area && !anchors.includes(mount.anchor));
}
