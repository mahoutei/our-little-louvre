import { gallery, hall, garden, type Point } from './layout';
import { alleyCenterZ, alleyEndZ, wingRoomAt, wingWalls } from './wingLayout';

export function areaAt(p: Point, annex: number[]) {
  const room = wingRoomAt(p, annex.length);
  if (room >= 0) return annex[room];
  if (p.x < -hall.halfWidth) return -3;
  if (p.x > hall.halfWidth) return -2;
  if (p.z < hall.alcoveZ) return -5;
  if (p.z > garden.frontZ) return -4;
  if (p.z < garden.backZ || p.x < -3) return -1;
  return 0;
}

// Flood out from the destination once, using the same obstacles as walking.
// The moving arrow then needs just a few grid lookups, even in a long annex.
export function routeTo(target: number, annex: number[]) {
  const step = 0.4;
  const width = Math.ceil((26 + (annex.length ? -alleyEndZ(annex.length-1) : 0))/step);
  const next = new Int32Array(width * 100).fill(-1);
  const cell = (x:number,z:number) => Math.round((z+31)/step)*width + Math.round((x+13)/step);
  const point = (i:number) => ({x:i%width*step-13,z:Math.floor(i/width)*step-31});
  for (const wall of [...gallery.walls,...wingWalls(annex.length)]) {
    const start=cell(wall.minX-.36,wall.minZ-.36);
    const end=cell(wall.maxX+.36,wall.maxZ+.36);
    for (let row=start;row<=end;row+=width) next.fill(-2,row,row+end%width-start%width+1);
  }
  const centers: Record<number,number[]> = {
    [-4]:[0,2],[-3]:[-8,-3],[-2]:[8,-13],[-1]:[-4,-13],[0]:[0,-6],[-5]:[0,-26],
  };
  const [x,z] = centers[target] ?? [hall.halfWidth-alleyCenterZ(annex.indexOf(target)),hall.salon.z];
  const root=cell(x,z);
  next[root]=root;
  const queue=[root];
  for(let i=0;i<queue.length;i++){
    const at=queue[i];
    for(const n of [at-width,at+width,at-1,at+1]){
      if(next[n]!==-1 || n%width===0 || n%width===width-1) continue;
      next[n]=at;
      queue.push(n);
    }
  }
  return (p:Point) => {
    let at=cell(p.x,p.z);
    if(next[at]<0){
      let distance=Infinity;
      for(let dx=-3;dx<=3;dx++) for(let dz=-3;dz<=3;dz++){
        const n=cell(p.x,p.z)+dx+dz*width;
        if(next[n]<0) continue;
        const q=point(n);
        const d=Math.hypot(q.x-p.x,q.z-p.z);
        if(d<distance){distance=d;at=n;}
      }
      if(next[at]<0) return p;
    }
    const direction=next[at]-at;
    for(let i=0;i<6 && next[at]-at===direction;i++) at=next[at];
    return point(at);
  };
}
