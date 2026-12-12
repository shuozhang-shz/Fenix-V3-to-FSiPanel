'use strict';

// Compare on the DME coordinates, even when the paired VOR is elsewhere.
// For this fixed-width index one minute of arc corresponds to one NM.
function separationNM(a,b){
  const rad=Math.PI/180,lat=a.dme_latitude*rad,end=b.dme_latitude*rad;
  const h=Math.sin((lat-end)/2)**2+Math.cos(lat)*Math.cos(end)*
    Math.sin((a.dme_longitude-b.dme_longitude)*rad/2)**2;
  return 120/rad*Math.asin(Math.min(1,Math.sqrt(h)));
}
function supplemental(x){
  // Some DFD feeds add a second terminal-only record for a TACAN.
  // Keep that record in the database, outside the frequency index.
  return /^ [TM]/.test(x.navaid_class)&&/^[A-Z0-9]{3}T$/.test(x.navaid_identifier)&&
    x.dme_ident===x.navaid_identifier&&x.navaid_latitude==null;
}
function protections(stations,extra=new Set()){
  const groups=new Map(),result=new Map();
  for(const x of stations){
    if(!Number.isFinite(x.dme_latitude)||!Number.isFinite(x.dme_longitude)||
       !Number.isFinite(x.navaid_frequency)||x.navaid_frequency<=0||
       !'DITM'.includes(x.navaid_class?.[1]||' ')||supplemental(x))continue;
    const key=Math.round(1000*x.navaid_frequency);
    if(!groups.has(key))groups.set(key,[]);
    groups.get(key).push(x);
  }
  for(const group of groups.values()){
    for(let i=0;i<group.length;i++)for(let j=i+1;j<group.length;j++){
      const a=group[i],b=group[j],nm=separationNM(a,b);
      // Do not treat two identifiers for one transmitter as independent.
      // Paired ILS/DME antennas can be closer than half a mile.
      const bothILS=a.navaid_class[1]==='I'&&b.navaid_class[1]==='I';
      if(nm<(bothILS?0.01:0.5)||Math.round(nm)>600)continue;
      const value=Math.max(1,Math.round(nm));
      // Supplemental localizers have their own protection field but
      // should not displace the nearest regular station.
      if(!extra.has(b)&&value<(result.get(a)??Infinity))result.set(a,value);
      if(!extra.has(a)&&value<(result.get(b)??Infinity))result.set(b,value);
    }
  }
  return result;
}
function trueStation(x){
  const lat=x.navaid_latitude??x.dme_latitude;
  return x.station_declination===0&&Math.abs(lat)>=60&&
    (x.area_code==='CAN'||Math.abs(lat)>=70);
}
function holdingCourse(x,trueApts,zeroNdb){
  const lat=x.waypoint_latitude,deg=x.inbound_holding_course;
  if(!Number.isInteger(deg)||!Number.isFinite(lat))return deg;
  if(x.region_code!=='ENRT')return trueApts.has(x.region_code)?deg/10:deg;
  const polar=lat<=-70||(x.icao_code==='CY'&&lat>=60&&
    (lat>=70||zeroNdb.has([x.icao_code,x.waypoint_identifier,lat,x.waypoint_longitude].join('|'))));
  return polar?deg/10:deg;
}
function merit(x){
  const c=x.navaid_class;
  if(c?.[2]==='U'){
    if(c[1]==='I'&&x.range===25)return '0';
    if(x.range>=250)return '3';
    return ' ';
  }
  return ({T:'0',L:'1',H:'2'})[c?.[2]]||' ';
}
// The target format splits the last two characters of a 30-column
// source name into separate slots. They are not operational flags.
function nameParts(name){
  const s=String(name??'').padEnd(30);
  return [s.slice(0,25),s[28],s[29]];
}
module.exports={protections,separationNM,supplemental,holdingCourse,merit,trueStation,nameParts};
