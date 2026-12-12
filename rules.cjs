'use strict';
// Infer omitted format flags from independent fields. No per-airport or per-cycle data.
function runwayClass(r,ap,all){
  const rw=r.runway_identifier;
  if(ap.country_3letter==='USA'&&ap.fuel==null&&ap.time_zone==null&&r.surface_code==='WATE'&&
     r.threshold_crossing_height>0&&r.traffic_pattern==null&&r.runway_lights==='N')return 'F';
  if(ap.country_3letter==='ATA'&&(!r.traffic_pattern||r.traffic_pattern==='N'))return 'T';
  if(ap.fuel!=null&&ap.ata_iata_code&&r.traffic_pattern==null&&r.runway_lights==='N'&&
     ap.longest_runway_surface_code==='U')return 'T';
  const reciprocal='RW'+String((Number(rw.slice(2,4))+17)%36+1).padStart(2,'0')+
    ({L:'R',R:'L'}[rw.slice(4)]||rw.slice(4));
  if(r.traffic_pattern==null&&(r.llz_identifier||all.some(v=>v.llz_identifier&&v.runway_identifier===reciprocal)))return 'T';
  if(ap.time_zone==null&&ap.fuel==null&&(ap.ifr_capability==='Y'||ap.ifr_capability==null))return 'T';
  if(r.threshold_crossing_height===0)return 'V';
  if(r.traffic_pattern==null && r.runway_lights==='N'){
    if((ap.country_3letter==='USA'||ap.area_code==='LAM') &&
       ['GRAS','WATE','ASPH'].includes(r.surface_code))return 'F';
    return 'M';
  }
  return 'S';
}
function airportClass(ap,rwys){
  if(ap.fuel!=null&&rwys.length&&rwys.every(r=>r.recordClass==='T'))return 'T';
  if(ap.time_zone!=null||ap.fuel!=null)return 'S';
  if(ap.country_3letter==='USA'&&ap.transition_altitude>0&&ap.ifr_capability!=null)return 'F';
  if(rwys.some(v=>v.recordClass==='T'))return 'T';
  if(rwys.some(v=>v.recordClass==='F'))return 'F';
  if(rwys.length&&rwys.every(v=>v.recordClass==='V'))return 'V';
  return 'T';
}
function polarTrue(ap,rwys){
  // In the north a whole-degree true heading and the runway designation
  // can disambiguate true vs magnetic if there is no procedure flag.
  return ap.country_3letter==='CAN'&&ap.airport_ref_latitude>=60&&rwys.length>=2&&
    rwys.every(r=>Number.isInteger(r.runway_true_bearing)&&
      Math.abs(r.runway_true_bearing-10*Number(r.runway_identifier.slice(2,4)))<=5&&
      Math.abs(r.runway_magnetic_bearing-r.runway_true_bearing)>5);
}
function locPosition(x,rw){
  const pos=x.llz_position;
  // 100 m (328 ft) is also a legitimate offset. Suppress it only when
  // the two surveyed positions rule out that offset along the runway.
  if(pos!==Math.round(100/0.3048)||!rw||x.llz_position_reference==='+'||
     [rw.runway_latitude,rw.runway_longitude,rw.runway_true_bearing,rw.runway_length,
      x.llz_latitude,x.llz_longitude].some(v=>!Number.isFinite(v)))return pos;
  const rad=Math.PI/180,theta=rw.runway_true_bearing*rad;
  const dy=x.llz_latitude-rw.runway_latitude;
  const dx=((x.llz_longitude-rw.runway_longitude+540)%360-180)*Math.cos(rw.runway_latitude*rad);
  const proj=(dy*Math.cos(theta)+dx*Math.sin(theta))*rad*6371008.771415059/0.3048;
  const offset=proj-rw.runway_length+(rw.displaced_threshold_distance||0);
  return Math.abs(Math.abs(offset)-pos)>Math.max(100,0.01*rw.runway_length)?null:pos;
}
function locWidth(x,rw,ap,explicitPeer){
  if(x.llz_width==null)return 0;
  const width=Math.round(100*x.llz_width);
  // A DFD fallback models a 700 ft sector. A real published sector can
  // produce the same number, particularly in the US. Preserve that value
  // for US facilities and untrustworthy baselines. For military sites
  // preserve ambiguous four-letter I-series stations and unknown IDs.
  if(!rw || !ap || ap.country_3letter==='USA' || ap.country_3letter==='PRI' ||
     (ap.airport_type==='M'&&(!x.llz_identifier||/^I[A-Z0-9]{3}$/.test(x.llz_identifier))) ||
     (explicitPeer && width%10===0) ||
     !(rw.runway_length>0) || x.llz_position==null || x.llz_position_reference==='-' ||
     !(x.llz_position>=0) || locPosition(x,rw)==null)return width;
  const length=rw.runway_length+x.llz_position;
  const nominal=Math.round(Math.min(6,360/Math.PI*Math.atan(350/length))*100);
  return width===nominal?0:width;
}
function airportDatum(ap,kind){
  if(kind==='F'||(ap.country_3letter==='USA'&&kind==='S'))return 'NAR';
  return 'WGE';
}
// The airport summary selects a surface category, not necessarily the
// longest of all physical strips. The RUNWAY table keeps every strip.
const paved=new Set(['ASPH','CONC','BITU','PAVD','TARM','MACA','BRCK','SELD']);
function reportedLength(ap,rwys,max){
  if(ap.longest_runway_surface_code!=='H')return max;
  const hard=rwys.filter(r=>paved.has(r.surface_code)&&r.runway_length>0);
  return hard.length?Math.max(...hard.map(r=>r.runway_length)):max;
}
function surface(ap,rwys,longest){
  if(ap.fuel!=null&&ap.country_3letter!=='ATA'&&rwys.length&&rwys.every(r=>r.recordClass==='T'))return ap.longest_runway_surface_code||' ';
  if(ap.fuel!=null)return ' ';
  if(rwys.some(r=>r.runway_length===longest&&r.surface_code==='WATE'))return 'W';
  return ap.longest_runway_surface_code||' ';
}
function initialBearing(a,b){
  const rad=Math.PI/180;
  const lat=a.waypoint_latitude*rad,end=b.waypoint_latitude*rad;
  const diff=(b.waypoint_longitude-a.waypoint_longitude)*rad;
  return (Math.atan2(Math.sin(diff)*Math.cos(end),Math.cos(lat)*Math.sin(end)-
    Math.sin(lat)*Math.cos(end)*Math.cos(diff))/rad+360)%360;
}
function markTrueLeg(a,b){
  if(!a||a.route_identifier!==b.route_identifier||!(a.inbound_distance>0)||
     !Number.isInteger(a.outbound_course)||!Number.isInteger(b.inbound_course)||
     !a.outbound_course||!b.inbound_course)return;
  const pole=Math.min(Math.abs(a.waypoint_latitude),Math.abs(b.waypoint_latitude));
  const north=a.area_code==='CAN'&&b.area_code==='CAN'&&pole>=60;
  // A boundary fix may preserve the preceding area's ICAO. For the
  // Canadian side check both whole-degree tangents before tagging the leg.
  const crossing=a.area_code==='CAN'&&b.area_code==='CAN'&&a.boundary&&
    a.icao_code!==b.icao_code&&b.icao_code==='CY'&&a.inbound_distance>=1;
  if(!(crossing||pole>=70||north||a.crusing_table_identifier==='TZ'&&pole>=60))return;
  const delta=(u,v)=>Math.abs(((u-v+540)%360)-180);
  const tol=north?2.25:crossing?0.5:0.65;
  // Require both tangents of the great circle, not a latitude cutoff alone.
  if(delta(initialBearing(a,b),a.outbound_course)<=tol &&
     delta(initialBearing(b,a)+180,b.inbound_course)<=tol){
    a.trueOut=true;b.trueIn=true;
  }
}
// An EU record covers a range of fixes, including both endpoints. Route
// names can be reused. Never cross a break or guess between repeated fixes.
function markRestrictions(ordered,restrictions,checks={restrictionRecords:0,matchedRestrictions:0}){
  const routes=new Map();
  for(const leg of ordered){
    if(!routes.has(leg.route_identifier))routes.set(leg.route_identifier,[]);
    routes.get(leg.route_identifier).push(leg);
  }
  for(const row of restrictions){
    checks.restrictionRecords++;
    const list=routes.get(row.route_identifier);
    if(!list)continue;
    const candidates=side=>list.reduce((matches,x,i)=>{
      if(x.waypoint_identifier===row[side+'_waypoint_identifier'] &&
         x.icao_code===row[side+'_waypoint_icao_code'] &&
         x.waypoint_ref_table?.trim()===row[side+'_waypoint_ref_table']?.trim())matches.push(i);
      return matches;
    },[]);
    const locate=side=>{
      const indices=candidates(side);
      if(indices.length<2)return indices;
      const lat=row[side+'_waypoint_latitude'],lon=row[side+'_waypoint_longitude'];
      if(!Number.isFinite(lat)||!Number.isFinite(lon))return indices;
      return indices.filter(i=>Math.abs(list[i].waypoint_latitude-lat)<1e-5&&
        Math.abs(list[i].waypoint_longitude-lon)<1e-5);
    };
    const a=locate('start'),b=locate('end');
    if(a.length!==1||b.length!==1)continue;
    const lo=Math.min(a[0],b[0]),hi=Math.max(a[0],b[0]);
    if(list.slice(lo,hi).some((x,i)=>!(x.inbound_distance>0)||x.seqno>=list[lo+i+1].seqno))continue;
    checks.matchedRestrictions++;
    for(let i=lo;i<=hi;i++)list[i].restricted=true;
  }
}
// A route may cross the Canadian true/magnetic boundary within one leg.
// Only extend a confirmed outbound true course to the same fix's inbound
// field when its own arrival tangent independently agrees to one degree.
function markInboundTrue(a,b){
  if(!a||a.route_identifier!==b.route_identifier||!b.trueOut||b.trueIn||
     b.area_code!=='CAN'||!(b.waypoint_latitude>=60)||!(a.inbound_distance>0)||
     !Number.isInteger(b.inbound_course)||!b.inbound_course)return;
  if(Math.abs((initialBearing(b,a)-b.inbound_course+720)%360-180)<=1)b.trueIn=true;
}

function airportNavaids(rows){
  const centers=new Map(),approach=new Map(),departure=new Set(),arrival=new Set(),bands=new Map();
  const key=(id,ident,icao)=>[id,ident,icao].join('|');
  for(const x of rows("SELECT DISTINCT airport_identifier,msa_center,msa_center_icao_code FROM tbl_ps_airport_msa WHERE msa_center_ref_table='D '")){
    const id=x.airport_identifier;
    centers.set(id,centers.has(id)?null:key(id,x.msa_center,x.msa_center_icao_code));
  }
  for(const x of rows("SELECT DISTINCT airport_identifier,recommended_navaid,recommended_navaid_icao_code,route_type FROM tbl_pf_iaps WHERE recommended_navaid_ref_table='D '")){
    const k=key(x.airport_identifier,x.recommended_navaid,x.recommended_navaid_icao_code);
    approach.set(k,approach.get(k)||['V','D','T'].includes(x.route_type));
  }
  for(const [table,set] of [['tbl_pd_sids',departure],['tbl_pe_stars',arrival]]){
    for(const x of rows("SELECT airport_identifier AS id,recommended_navaid AS ident,recommended_navaid_icao_code AS ic FROM "+table+" WHERE recommended_navaid_ref_table='D ' UNION SELECT airport_identifier,waypoint_identifier,waypoint_icao_code FROM "+table+" WHERE waypoint_ref_table='D '"))
      set.add(key(x.id,x.ident,x.ic));
  }
  const onRoute=new Set();
  for(const x of rows("SELECT DISTINCT waypoint_identifier,icao_code FROM tbl_er_enroute_airways WHERE waypoint_ref_table='D '"))
    onRoute.add(x.waypoint_identifier+'|'+x.icao_code);
  for(const n of rows("SELECT navaid_identifier,icao_code,navaid_class,navaid_name,coalesce(navaid_latitude,dme_latitude) AS lat,coalesce(navaid_longitude,dme_longitude) AS lon FROM tbl_d_vhfnavaids WHERE substr(navaid_class,1,1)='V' OR substr(navaid_class,2,1)='T'")){
    if(n.lat==null||n.lon==null)continue;
    const band=Math.floor(n.lat);
    if(!bands.has(band))bands.set(band,[]);
    bands.get(band).push(n);
  }
  return ap=>{
    const id=ap.airport_identifier,center=centers.get(id);
    if(!center||!approach.has(center)||ap.ifr_capability!=='Y'||ap.airport_type!=='C')return;
    const lat=ap.airport_ref_latitude,lon=ap.airport_ref_longitude;
    if(lat==null||lon==null)return;
    const rad=Math.PI/180;
    let candidate;
    for(let i=Math.floor(lat)-1;i<=Math.floor(lat)+1;i++){
      for(const n of bands.get(i)||[]){
        // Unique VOR or TACAN within 5 NM, including across the date line.
        const h=Math.sin((n.lat-lat)*rad/2)**2+Math.cos(lat*rad)*Math.cos(n.lat*rad)*Math.sin((n.lon-lon)*rad/2)**2;
        if(h>Math.sin(5*1852/(2*6371008.771415059))**2)continue;
        if(candidate)return;
        candidate=n;
      }
    }
    if(!candidate||!candidate.navaid_class.startsWith('V'))return;
    const ident=candidate.navaid_identifier;
    if(key(id,ident,candidate.icao_code)!==center)return;
    // Independent evidence when the VOR does not share the airport
    // code: match the published name and corroborate it across procedures.
    const name=candidate.navaid_name?.trim(),airport=ap.airport_name?.trim();
    const nameMatch=name&&name.length>=3&&(name===airport||airport?.startsWith(name+' '));
    const sid=departure.has(center),star=arrival.has(center);
    const route=onRoute.has(ident+'|'+candidate.icao_code);
    if(nameMatch&&ap.ata_iata_code&&approach.get(center)&&
       ((sid&&star)||(route&&(sid||star))))return candidate;
    if((id.slice(-3)===ident&&approach.get(center))||
       (ap.ata_iata_code===ident&&departure.has(center)&&arrival.has(center)))return candidate;
  };
}
module.exports={reportedLength,markInboundTrue,markRestrictions,airportNavaids,locPosition,initialBearing,markTrueLeg,runwayClass,airportClass,polarTrue,locWidth,airportDatum,surface};
