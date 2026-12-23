import { expect,it } from 'vitest';
import { areaForAnchor } from '../../shared/galleries';
import { nextWallMount,wallMounts } from '../../shared/wallFrames';
import { hall } from '../../src/museum/layout';
import { parseManifest } from '../../src/exhibits/manifest';
import sample from '../../public/content/exhibits.json';

it('reuses a removed original wall position before adding extras',()=>{
  const anchors=sample.exhibits.map(e=>e.anchor);
  for(const anchor of anchors.filter(a=>a!=='EXHIBIT_FINALE')){
    expect(nextWallMount(areaForAnchor(anchor),anchors.filter(a=>a!==anchor))?.anchor).toBe(anchor);
  }
});

it('mounts each extra frame once and stops at the safe wall limit',()=>{
  const anchors=sample.exhibits.map(e=>e.anchor);
  for (const area of [-4,-3,-2,-1]) {
    const positions=wallMounts.filter(m=>m.area===area);
    expect(positions.length).toBeGreaterThan(0);
    for (const position of positions) {
      expect(nextWallMount(area,anchors)).toEqual(position);
      expect(areaForAnchor(position.anchor)).toBe(area);
      anchors.push(position.anchor);
    }
    expect(nextWallMount(area,anchors)).toBeUndefined();
  }
  expect(new Set(anchors).size).toBe(anchors.length);
  const expanded={...sample,exhibits:[...sample.exhibits,...wallMounts.map(({anchor})=>({...sample.exhibits[0],anchor,id:anchor,empty:true,published:false}))]};
  expect(parseManifest(expanded,'private').exhibits.filter(e=>e.empty)).toHaveLength(wallMounts.length);
});

it('keeps outer wall frames clear of corners and neighbors',()=>{
  for(const [i,wall] of hall.wings.entries()){
    const z=[...wall.exhibits.map(e=>e.z),...wallMounts.filter(m=>m.area===i-3 && m.z!==undefined).map(m=>m.z!)].sort((a,b)=>a-b);
    expect(z[0]-wall.farZ).toBeGreaterThan(1);
    expect(wall.nearZ-z.at(-1)!).toBeGreaterThan(1);
    z.slice(1).forEach((value,j)=>expect(value-z[j]).toBeGreaterThan(2));
  }
});
