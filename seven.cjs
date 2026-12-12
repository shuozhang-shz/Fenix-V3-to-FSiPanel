'use strict';
const {initialBearing}=require('./rules.cjs');
const rad=Math.PI/180;
const gap=(a,b)=>Math.abs((a-b+900)%360-180);
const index=(...values)=>values.join('|');
// WGS84 local tangent plane in feet. Project on the runway, not the
// antenna-to-threshold line (the glide slope antenna is off the axis).
function along(r,lat,lon){
  if(![r.runway_latitude,r.runway_longitude,r.runway_true_bearing,lat,lon].every(Number.isFinite))return null;
  const phi=(lat+r.runway_latitude)*rad/2, heading=r.runway_true_bearing*rad;
  const e=0.00669437999014, k=1-e*Math.sin(phi)**2, unit=6378137*rad/0.3048;
  const n=unit*(1-e)*(lat-r.runway_latitude)/k**1.5;
  const east=unit*((lon-r.runway_longitude+540)%360-180)*Math.cos(phi)/Math.sqrt(k);
  return n*Math.cos(heading)+east*Math.sin(heading);
}
function width(value,x,r,ap){
  if(!value||!r||!ap||x.llz_position_reference?.trim()||!(r.runway_length>0)||
     !Number.isFinite(x.llz_position)||x.llz_position<0)return value;
  const nominal=feet=>Math.round(Math.min(6,2/rad*Math.atan(350/feet))*100);
  const length=r.runway_length+x.llz_position;
  if(nominal(length)!==value)return value;
  const loc=along(r,x.llz_latitude,x.llz_longitude);
  if(!(loc>0))return value;
  // Heuristic: a 700 ft sector computed on the full strip can include
  // pavement before a displaced threshold. Do not erase a measured
  // width solely because it coincides with the nominal sector.
  if(['USA','PRI'].includes(ap.country_3letter)){
    const shift=r.displaced_threshold_distance;
    return shift>0 && Math.abs(length-shift-loc)<=0.5/0.3048 &&
      Math.abs(nominal(loc)-value)>2 ? 0 : value;
  }
  // Coarse military coordinates have insufficient resolution to verify
  // a nominal sector to hundredths. Keep a non-nominal width verbatim.
  const coarse=c=>Number.isFinite(c)&&Math.abs(c*36000-Math.round(c*36000))<0.001;
  if(ap.airport_type==='M'&&coarse(x.llz_latitude)&&coarse(x.llz_longitude)&&
     (x.gs_angle==null||(coarse(x.gs_latitude)&&coarse(x.gs_longitude))))return 0;
  const gs=along(r,x.gs_latitude,x.gs_longitude);
  if(Math.abs(loc-length)>3 || (gs>0&&x.gs_position>0&&Math.abs(gs-x.gs_position)>6))return 0;
  return value;
}
function heights(ils,legs){
  const profiles=new Map(),angles=new Map();
  for(const x of ils){
    if(!(x.gs_angle>0))continue;
    const k=index(x.airport_identifier,x.runway_identifier);
    if(!angles.has(k))angles.set(k,new Set());
    angles.get(k).add(Math.round(100*x.gs_angle));
  }
  const key=(a,r,id,ang)=>index(a,r,id,Math.round(100*ang));
  for(const x of legs){
    if(!x.recommended_navaid)continue;
    const k=key(x.airport_identifier,x.waypoint_identifier,x.recommended_navaid,-x.vertical_angle);
    if(!profiles.has(k))profiles.set(k,{alt:new Set(),procedures:new Set()});
    const p=profiles.get(k);
    p.alt.add(x.altitude1);
    if(x.procedure_identifier)p.procedures.add(x.procedure_identifier);
  }
  return (x,r)=>{
    if(x.gs_angle==null)return null;
    const base=r?.threshold_crossing_height??null;
    const p=profiles.get(key(x.airport_identifier,x.runway_identifier,x.llz_identifier,x.gs_angle));
    if(!r||p?.alt.size!==1||!Number.isFinite(r.landing_threshold_elevation)||
       !Number.isFinite(x.gs_elevation)||!(x.gs_position>0)||!(x.gs_angle>0))return base;
    const h=[...p.alt][0]-r.landing_threshold_elevation;
    const projected=x.gs_elevation-r.landing_threshold_elevation+x.gs_position*Math.tan(rad*x.gs_angle);
    const error=Math.abs(h-projected);
    if(h<20||h>99||error>2)return base;
    const multiple=angles.get(index(x.airport_identifier,x.runway_identifier))?.size>1;
    return base==null||multiple||Math.abs(h-base)>=10||
      (p.procedures.size>=2&&(Math.abs(h-base)>=5||(x.gs_angle!==3&&error<=1)))?h:base;
  };
}
function runway(v,all,ap,isTrue){
  const m=v.runway_magnetic_bearing,t=v.runway_true_bearing;
  // Prefer an explicit runway reference if a source provides it.
  if(v.course_flag==='T'||v.course_flag==='M')isTrue=v.course_flag==='T';
  const primary=isTrue?t:m,alternate=isTrue?m:t;
  const brg=primary??(alternate!=null&&ap.magnetic_variation!=null?
    (alternate+(isTrue?1:-1)*ap.magnetic_variation+360)%360:null);
  let elevation=v.landing_threshold_elevation??null;
  // A zero elevation is a value. Use the reciprocal only when a value
  // is absent and both ends describe the same unobstructed baseline.
  if(elevation==null&&Number.isFinite(v.runway_gradient)&&v.displaced_threshold_distance===0){
    const parts=/^RW(\d\d)([LRCWT]?)$/.exec(v.runway_identifier);
    if(parts){
      const other='RW'+String((Number(parts[1])+17)%36+1).padStart(2,'0')+({L:'R',R:'L'}[parts[2]]??parts[2]);
      const pair=all.find(w=>w.runway_identifier===other&&w.runway_length===v.runway_length);
      if(pair?.landing_threshold_elevation!=null&&pair.displaced_threshold_distance===0&&
         pair.runway_gradient!=null&&Math.abs(pair.runway_gradient+v.runway_gradient)<0.001&&v.runway_length>0)
        elevation=Math.round(pair.landing_threshold_elevation-v.runway_gradient*v.runway_length/100);
    }
  }
  return {brg,elevation};
}
// Keep enroute and terminal records independent even at a shared site.
// A region code alone does not identify an airport or offshore platform.
function ndbOwner(x,terminal){
  const id=x.airport_identifier?.trim()||'';
  return {id,section:terminal?'P':'D',subsection:terminal?'N':'B',kind:!terminal&&id?'T':'S'};
}
// Outbound only. An inbound course at the next fix can have a different
// reference. Require a straight high-level conventional leg to a VOR.
function trueExit(prev,a,b,variation,declination){
  if(!prev||!a||!b||a.trueOut||a.flightlevel!=='H'||a.route_type!=='O'||
     prev.route_identifier!==a.route_identifier||a.route_identifier!==b.route_identifier||
     !(prev.inbound_distance>0)||!(a.inbound_distance>0)||b.inbound_distance!==0||
     a.waypoint_ref_table!=='EA'||b.waypoint_ref_table?.trim()!=='D'||
     ![a.waypoint_latitude,a.waypoint_longitude,b.waypoint_latitude,b.waypoint_longitude].every(Number.isFinite)||
     !(Math.abs(variation)>=1)||!declination)return false;
  const course=a.outbound_course;
  return Number.isInteger(course)&&course>0&&course===a.inbound_course&&course===prev.outbound_course&&
    course===b.inbound_course&&gap(initialBearing(a,b),course)<=0.1&&
    gap(initialBearing(b,a)+180,course)<=0.1;
}
module.exports={width,heights,runway,ndbOwner,trueExit};
