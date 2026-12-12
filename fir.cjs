'use strict';
// DFDv2 supplies FIR/UIR boundaries rather than a region assignment per fix.
// Split edges into latitude bands so each ray only tests nearby segments.
function makeLookup(rows){
  const groups = new Map(), bands=new Map();
  for(const x of rows('SELECT * FROM tbl_uf_fir_uir ORDER BY fir_uir_indicator,fir_uir_identifier,seqno')){
    const type=x.fir_uir_indicator;
    if(!['F','B','U'].includes(type))continue;
    const id=x.fir_uir_identifier,key=type+id+x.fir_uir_address;
    if(!groups.has(key))groups.set(key,{type,id,oceanic:x.fir_uir_address?.startsWith('ZO'),points:[]});
    const lat=x.fir_uir_latitude, lon=x.fir_uir_longitude;
    if(lat!=null && lon!=null)groups.get(key).points.push([lat,lon]);
  }
  for(const g of groups.values()){
    const pts=g.points;
    // Unwrap a whole ring, not each edge separately. A Pacific FIR must
    // not cover the opposite hemisphere when it crosses the date line.
    for(let i=1;i<pts.length;i++){
      while(pts[i][1]-pts[i-1][1]>180)pts[i][1]-=360;
      while(pts[i][1]-pts[i-1][1]<-180)pts[i][1]+=360;
    }
    g.cx=(Math.min(...pts.map(p=>p[1]))+Math.max(...pts.map(p=>p[1])))/2;
    for(let i=0;i<pts.length;i++){
      let [a,b]=pts[i], [c,d]=pts[(i+1)%pts.length];
      if(a===c)continue;
      if(d-b>180)d-=360;
      if(b-d>180)d+=360;
      for(let k=Math.floor(Math.min(a,c));k<=Math.floor(Math.max(a,c));k++){
        if(!bands.has(k)) bands.set(k,new Map());
        const list=bands.get(k);
        if(!list.has(g))list.set(g,[]);
        list.get(g).push([a,b,c,d]);
      }
    }
  }
  const memo=new Map();
  return function(lat,lon){
    const k=lat+','+lon;
    if(memo.has(k))return memo.get(k);
    let fir='',uir='',rank=-1;
    for(const [g,edges] of bands.get(Math.floor(lat))||[]){
      const query=lon+360*Math.round((g.cx-lon)/360);
      let inside=false;
      for (const [a,b,c,d] of edges){
        if((a>lat)===(c>lat))continue;
        const x=b+(lat-a)*(d-b)/(c-a);
        if(x>query)inside=!inside;
      }
      if(!inside)continue;
      const priority=g.oceanic?0:1;
      if(g.type!=='U'&&priority>rank){fir=g.id;rank=priority;}
      if(g.type==='U')uir=g.id;
    }
    const ans=[fir,uir];
    if(memo.size<40000)memo.set(k,ans);
    return ans;
  };
}
module.exports=makeLookup;

