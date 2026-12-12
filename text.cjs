'use strict';
const fs=require('node:fs'),path=require('node:path');
const pad=(v,n)=>String(v??'').padEnd(n);
const fixed=x=>Number(x).toFixed(6);
const cmp=(a,b)=>a<b?-1:a>b?1:0;
const course=x=>String(Math.round(x??0)).padStart(3,'0');
const clean=x=>String(x||'').trim().replace(/[^A-Z0-9. /-]/g,'').trim().replace(/ /g,'_');
function navLine(id,name,lat,lon,tail){
  return pad(id,10)+pad(clean(name)||id,40)+pad(fixed(lat),13)+pad(fixed(lon),14)+tail;
}
function starLine(p,rwy,leg,next){
  const mode=leg.path_termination;
  let lat=leg.waypoint_latitude,lon=leg.waypoint_longitude;
  let desc='';
  const radial=mode==='CR'||mode==='VR';
  const action=radial?'IC'+course(leg.theta):mode==='FM'||mode==='VM'?'VT':
    ['CD','FD','VD','FC'].includes(mode)?'UD'+Number(leg.distance_time).toFixed(1):
    ['VI','CI'].includes(mode)&&next?.path_termination==='CF'&&next.course!=null?'IC'+course(next.course):'';
  if(action){
    desc=(leg.turn_direction?'/' + leg.turn_direction+'T':'')+'/'+(mode.startsWith('V')?'H':'T')+course(leg.course)+'/'+action;
    if(radial||(action.startsWith('UD')&&mode!=='FC')){lat=leg.recommended_navaid_latitude;lon=leg.recommended_navaid_longitude;}
    if(!radial&&action.startsWith('IC')){lat=next.waypoint_latitude;lon=next.waypoint_longitude;}
  }
  if(lat==null||lon==null)return '';
  const fo='YB'.includes(leg.waypoint_description_code?.[1]||' ')?'FO':'';
  const alt=leg.altitude1==null?'---':leg.altitude1+({'+':'+','-':'-',B:'+'}[leg.altitude_description]||'');
  return pad(p,16)+pad(action.startsWith('UD')&&mode!=='FC'?(mode==='FD'&&leg.waypoint_identifier!==leg.recommended_navaid?leg.recommended_navaid:''):leg.waypoint_ref_table==='PA'&&leg.waypoint_identifier?.length===3?'K'+leg.waypoint_identifier:leg.waypoint_identifier,6)+pad(desc,16)+pad(alt,7)+pad(rwy||'---',13)+
    pad(fixed(lat),12)+pad(fixed(lon),13)+fo;
}
// FSiPanel represents AF arcs in the text index with intermediate DME fixes.
// The ROM retains the published AF leg, including the end fix and the full arc.
function arcPoints(x,declinations){
  const {recommended_navaid_latitude:lat,recommended_navaid_longitude:lon,course:start,theta:end,rho:r}=x;
  if([lat,lon,start,end,r].some(v=>v==null)||!(r>0))return null;
  const sign=x.turn_direction==='L'?-1:1;
  const sweep=Math.round(((end-start)*sign+360)%360*10)/10;
  const parts=sweep<20?1:sweep<=45?3:sweep<=90?4:6;
  const mag=declinations.get(lat+','+lon)??0;
  const rad=Math.PI/180,phi=lat*rad,dist=r*1852/6371008.771415059;
  const fixes=[];
  let track=start+mag;
  const step=sign*Math.round(sweep/parts*1000)/1000;
  for(let i=1;i<parts;i++){
    track+=step;
    if(track<0)track+=360;
    if(track>=360)track-=360;
    const bearing=track;
    const h=bearing*rad;
    const dest=Math.asin(Math.sin(phi)*Math.cos(dist)+Math.cos(phi)*Math.sin(dist)*Math.cos(h));
    const dl=Math.atan2(Math.sin(h)*Math.sin(dist)*Math.cos(phi),Math.cos(dist)-Math.sin(phi)*Math.sin(dest));
    const label='D'+course(bearing)+String.fromCharCode(64+Math.min(26,Math.round(r)));
    fixes.push({...x,waypoint_identifier:label,waypoint_latitude:dest/rad,waypoint_longitude:(lon+dl/rad+540)%360-180});
  }
  return fixes;
}
class TextFiles{
  constructor(dir){this.dir=dir;this.declinations=new Map();this.navs=new Map();this.ints=new Map();this.stars=new Map();}
  add(m,id,lat,lon,line){
    if(!id||lat==null||lon==null)return;
    const key=id+'|'+fixed(lat)+'|'+fixed(lon)+(m===this.navs?line.slice(77,80):'');
    if(!m.has(key))m.set(key,{id,lat,lon,line});
  }
  nav(x,lat,lon,type){
    const id=x.navaid_identifier;
    if(type==='VOR')this.declinations.set(lat+','+lon,x.station_declination??x.magnetic_variation??0);
    this.add(this.navs,id,lat,lon,navLine(id,x.navaid_name,lat,lon,type+' '+x.navaid_frequency.toFixed(2)+' '+x.area_code));
  }
  fix(x){
    const id=x.waypoint_identifier,lat=x.waypoint_latitude,lon=x.waypoint_longitude;
    this.add(this.ints,id,lat,lon,navLine(id,x.waypoint_name,lat,lon,x.area_code));
  }
  star(id,p,legs,rwys){
    if(id.length===3)id='K'+id;
    if(!this.stars.has(id))this.stars.set(id,[]);
    const groups=new Map(), applicable=new Set();
    for(const {x,tr} of legs){
      const typ=Number(x.route_type),g=typ+'|'+tr;
      if(!groups.has(g))groups.set(g,{typ,tr,list:[]});
      groups.get(g).list.push(x);
      if(tr.startsWith('RW')&&typ%3!==1)applicable.add(tr.slice(2).replace(/T$/,''));
    }
    if(!applicable.size){
      const normal=rwys.filter(r=>!['M','V','F'].includes(r.recordClass));
      for(const k of normal.length?normal:rwys)applicable.add(k.runway_identifier.slice(2).replace(/T$/,''));
    }
    const ordered=[...groups.values()].sort((a,b)=>a.typ-b.typ||cmp(a.tr,b.tr));
    const common=ordered.filter(v=>v.typ%3===2);
    const body=[];
    for(const {typ,tr,list} of ordered){
      const entry=typ%3===1;
      const name=entry?tr+'.'+p:p;
      const runway=!entry&&tr.startsWith('RW')?tr.slice(2).replace(/T$/,''):'';
      for(let i=0;i<list.length;i++){
        const leg=list[i],k=leg.waypoint_identifier;
        const fromFix=['FM','FD'].includes(leg.path_termination);
        const joined=k&&typ%3===0&&ordered.some(c=>c.typ%3!==0&&c.list.at(-1).waypoint_identifier===k);
        if(joined&&fromFix&&i<=1)continue;
        if(!i&&fromFix&&k&&!joined&&k!==leg.recommended_navaid){
          const anchor=starLine(name,runway,{...leg,path_termination:'IF',altitude1:null});
          if(anchor)body.push(anchor);
        }
        if(k&&entry&&i===list.length-1&&common.some(c=>c.list[0].waypoint_identifier===k))continue;
        if(joined&&!i)continue;
        if(leg.path_termination==='AF'){
          const points=arcPoints(leg,this.declinations);
          if(points!==null){
            for(const point of points)body.push(starLine(name,runway,point));
            continue;
          }
        }
        const line=starLine(name,runway,leg,list[i+1]);
        if(line)body.push(line);
      }
    }
    this.stars.get(id).push({name:p,head:'T    '+pad(p,13)+pad(p,13)+[...applicable].sort().join(','),body});
  }
  save(){
    for(let a=0;a<90;a++)for(let b=0;b<=180;b++)for(const c of 'ENSW'){
      const x=String(a).padStart(2,'0'),y=String(b%100).padStart(2,'0');
      const id=x+(b>=100?c+y:y+c),lat='SW'.includes(c)?-a:a,lon='NW'.includes(c)?-b:b;
      this.add(this.ints,id,lat,lon,navLine(id,id,lat,lon,'   '));
    }
    const counts={};
    const write=(name,lines)=>{
      counts[name]=lines.length;
      fs.writeFileSync(path.join(this.dir,name+'.txt'),lines.length?lines.join('\r\n')+'\r\n':'','utf8');
    };
    for(const name of ['navs','ints']){
      const data=Array.from(this[name].values()).sort((a,b)=>cmp(a.id,b.id)||a.lat-b.lat||cmp(a.line.slice(77,80),b.line.slice(77,80)));
      write(name,data.map(x=>x.line));
      this[name].clear();
    }
    const lines=[];
    let previousName=null;
    for(const [ap,procs] of [...this.stars].sort(([a],[b])=>cmp(a,b))){
      lines.push('','['+ap+']',...procs.map(x=>x.head));
      // The separator is emitted on a change of procedure name, even across an airport boundary.
      for(const {name,body} of procs){
        if(name!==previousName)lines.push('');
        lines.push(...body);
        previousName=name;
      }
    }
    write('stars',lines);
    return counts;
  }
}
module.exports={TextFiles,starLine,arcPoints};

