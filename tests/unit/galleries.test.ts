import { expect, it } from 'vitest';
import { areaForAnchor, planRooms, nextRoom } from '../../shared/galleries';
import { gallery } from '../../src/museum/layout';
import { moveOnFloor } from '../../src/museum/movement';
import { areaAt, routeTo } from '../../src/museum/guide';
import { wingWalls, visibleWingRooms } from '../../src/museum/wingLayout';

it('maps the side galleries, fountain and letter to their physical positions', () => {
  for (const [anchor,x,z] of [['EXHIBIT_01',-9,1],['EXHIBIT_06',9,-12],['EXHIBIT_02',0,4],['EXHIBIT_09',-4,-13],['EXHIBIT_FINALE',0,-27]] as const)
    expect(areaAt({x,z},[])).toBe(areaForAnchor(anchor));
  expect(areaAt({x:0,z:-7},[])).toBe(0);
  expect(areaAt({x:12,z:-21},[3])).toBe(3);

});

it.each([-3,-2,-1,0,-5,1,2,3])('leads a walker to gallery %i without hitting a wall',(target)=>{
  const annex=[1,2,3];
  const walls=[...gallery.walls,...wingWalls(annex.length)];
  const guide=routeTo(target,annex);
  let p={x:0,z:5};
  for(let i=0;i<1000 && areaAt(p,annex)!==target;i++){
    const goal=guide(p);
    const scale=.12/Math.hypot(goal.x-p.x,goal.z-p.z);
    p=moveOnFloor(p,{x:(goal.x-p.x)*scale,z:(goal.z-p.z)*scale},walls);
  }
  expect(areaAt(p,annex)).toBe(target);
});

it('keeps a named empty expansion walkable and preserves legacy rooms', () => {
  const rooms=planRooms([{index:2,name:'Paris',theme:-3}], [1]);
  expect(rooms.find(r=>r.index===1)).toBeDefined();
  expect(nextRoom(rooms,4)).toBe(3);
  expect(nextRoom(rooms,3)).toBeNull();
  expect(visibleWingRooms({capacity:6,total:0,alleys:[{index:2,remaining:6,exhibits:[],name:'Paris'}]})).toHaveLength(1);
});
