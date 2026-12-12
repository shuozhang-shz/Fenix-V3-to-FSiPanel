'use strict';
const rules=require('./rules.cjs');
const derive=require('./seven.cjs');
const radio=require('./radio.cjs');
const makeLookup=require('./fir.cjs');
const {TextFiles}=require('./text.cjs');
const str=(x,n=1)=>String(x??'').padEnd(n);
const num=(x,n,f=1)=>x==null?str('',n):String(Math.round(x*f)).padStart(n,'0');
const mag=x=>x==null?'     ':(x<0?'W':'E')+num(Math.abs(x),4,10);
const scale=(x,f)=>x==null?null:Math.round(x*f*10000)/10000;
const ref=x=>Array.from(str(x,2).slice(0,2));
const sort=(a,b)=>a<b?-1:a>b?1:0;
function parallels(t,rwys){
  if(!/^RW\d\dB$/.test(t))return [t||''];
  const shared=rwys.filter(r=>r.startsWith(t.slice(0,4))&&/[LCR]$/.test(r));
  return shared.length?shared:[t];
}
function circling(legs,rwys){
  const p=legs[0].procedure_identifier;
  const suffix=p.endsWith('T')?p.at(-2):p.at(-1);
  const type=legs.find(x=>x.route_type!=='A')?.route_type||p[0];
  const fix=legs.find(x=>x.waypoint_ref_table==='PG' && x.waypoint_identifier?.startsWith('RW'));
  const run=fix?[fix.waypoint_identifier]:rwys;
  return run.length?run.map(x=>type+x.slice(2)+(x.length===4?'-':'')+suffix):[p];
}
function exportData({rows,put,dir,status,year}){
  const checks={widthDefaults:0,profileHeights:0,derivedElevations:0,derivedBearings:0,
    enrouteNdbWithOwner:0,terminalNdbWithoutOwner:0,additionalTrueExits:0,restrictionRecords:0,matchedRestrictions:0,restrictedFixes:0};
  const daylight=require('./zones.cjs').daylight(year);
  const airports=new Map(), runways=new Map(),txt=new TextFiles(dir);
  const region=makeLookup(rows);
  const all=(t,order='')=>rows('SELECT * FROM tbl_'+t+(order?' ORDER BY '+order:''));
  const available=new Set(Array.from(rows("SELECT name FROM sqlite_master WHERE type IN ('table','view')"),x=>x.name.toLowerCase()));
  const recommended=available.has('tbl_ps_airport_msa')?rules.airportNavaids(rows):()=>null;
  const trueApts=new Set();
  for(const table of ['pf_iaps','pd_sids','pe_stars']){
    for(const x of rows("SELECT DISTINCT airport_identifier FROM tbl_"+table+" WHERE course_flag='T'"))trueApts.add(x.airport_identifier);
  }
  const getRwys=id=>runways.get(id)||[];
  const codes=id=>getRwys(id).map(x=>x.runway_identifier);
  const icao=id=>airports.get(id)?.icao_code||'  ';
  const arp=x=>['S',x.area_code,'P',x.airport_identifier,x.icao_code??icao(x.airport_identifier)];
  const planning=(name,key,lat,lon,n=2,extra=[])=>{
    // A missing airport continuation block also omits its fuel field.
    const sparse=name==='AIRPORT'&&airports.get(key[3])?.fuel==null;
    const [fir,uir]=sparse?['','']:region(lat,lon);
    if(fir||uir||name==='AIRPORT')put(name+'_FLIGHT_PLANNING_CONTINUATION',[...key,n,'P',fir,uir,' ',...extra]);
  };
  status('正在转换机场、跑道和 ILS…');
  for(const x of all('pg_runways','airport_identifier,runway_identifier')){
    if(!runways.has(x.airport_identifier))runways.set(x.airport_identifier,[]);
    runways.get(x.airport_identifier).push(x);
  }
  for(const x of all('pa_airports')){
    airports.set(x.airport_identifier,x);
    const rw=getRwys(x.airport_identifier);
    for(const v of rw)v.recordClass=rules.runwayClass(v,x,rw);
    const kind=rules.airportClass(x,rw);
    const key=[kind,...arp(x).slice(1),'A',x.ata_iata_code||''];
    const max=Math.max(0,...rw.map(v=>v.runway_length));
    const isTrue=rules.polarTrue(x,rw)||trueApts.has(x.airport_identifier)||rw.some(v=>v.runway_identifier.endsWith('T'));
    if(isTrue)trueApts.add(x.airport_identifier);
    const nav=recommended(x);
    const sl=x.speed_limit_altitude;
    const limit=sl==null?null:String(sl).startsWith('FL')?Number(sl.slice(2))*100:Number(sl);
    put('AIRPORT',[...key,'1',Number.isFinite(limit)?limit:null,num(Math.floor(rules.reportedLength(x,rw,max)/100),3),str(x.ifr_capability),rules.surface(x,rw,max),x.airport_ref_latitude,
      x.airport_ref_longitude,scale(x.magnetic_variation,0.1),x.elevation,x.speed_limit,str(nav?.navaid_identifier,4),str(nav?.icao_code,2),x.transition_altitude,
      x.transition_level,str(x.airport_type),str(x.time_zone,3),daylight(x),isTrue?'T':x.fuel==null&&kind==='S'?' ':'M',rules.airportDatum(x,kind),str(x.airport_name,30)]);
    planning('AIRPORT',key,x.airport_ref_latitude,x.airport_ref_longitude,3,[' ','','  ']);
    for(const v of rw){
      const {brg,elevation}=derive.runway(v,rw,x,isTrue);
      if(v.landing_threshold_elevation==null&&elevation!=null)checks.derivedElevations++;
      if((isTrue?v.runway_true_bearing:v.runway_magnetic_bearing)==null&&brg!=null)checks.derivedBearings++;
      put('RUNWAY',[v.recordClass,...arp(v).slice(1),'G',v.runway_identifier,'1',v.runway_length,brg==null?null:Math.trunc(brg)||360,
        v.runway_latitude,v.runway_longitude,scale(v.runway_gradient,10),null,elevation,
        v.displaced_threshold_distance,v.threshold_crossing_height,v.runway_width,v.recordClass==='F'?(v.threshold_crossing_height===50?'D':'V'):' ',v.llz_identifier||'',
        str(v.llz_mls_gls_category),'0000','',' ',str('',22)]);
    }
  }
  const ils=Array.from(all('pi_localizers_glideslopes'));
  const height=derive.heights(ils,rows("SELECT airport_identifier,waypoint_identifier,recommended_navaid,altitude1,vertical_angle,procedure_identifier FROM tbl_pf_iaps WHERE waypoint_ref_table='PG' AND route_type='I' AND altitude_description='@' AND altitude1 IS NOT NULL AND vertical_angle<0"));
  const explicit=new Set();
  const rwOf=x=>getRwys(x.airport_identifier).find(k=>k.runway_identifier===x.runway_identifier);
  for(const x of ils){
    if(x.llz_width && rules.locWidth(x,rwOf(x),airports.get(x.airport_identifier),false)>0)
      explicit.add(x.airport_identifier);
  }
  for(const x of ils){
    const trueLoc=trueApts.has(x.airport_identifier)&&x.station_declination===0;
    const rw=rwOf(x);
    const initial=rules.locWidth(x,rw,airports.get(x.airport_identifier),explicit.has(x.airport_identifier));
    const sector=derive.width(initial,x,rw,airports.get(x.airport_identifier));
    const tch=height(x,rw);
    if(sector!==initial)checks.widthDefaults++;
    if(tch!=null&&tch!==rw?.threshold_crossing_height)checks.profileHeights++;
    const supplemental=rw?.recordClass==='T'&&rw.traffic_pattern==null&&rw.runway_lights==='N';
    const key=arp(x);
    if(supplemental)key[0]='T';
    put('AIRPORT_LOCALIZER_AND_GLIDE_SLOPE',[...key,'I',x.llz_identifier,str(x.ils_mls_gls_category),supplemental?'0':'1',
      x.llz_frequency,x.runway_identifier,x.llz_latitude,x.llz_longitude,scale(x.llz_bearing,trueLoc?0.1:1),x.gs_latitude,x.gs_longitude,
      num(rules.locPosition(x,rw),4),str(x.llz_position_reference),num(x.gs_position,4),sector,
      x.gs_angle,trueLoc?'T0000':mag(x.station_declination),tch,x.gs_elevation,
      '','  ',' ',' ']);
  }
  for (const x of all('pb_gates'))put('AIRPORT_GATE',['G',...arp(x).slice(1),'B',x.gate_identifier,'0',x.gate_latitude,x.gate_longitude,str(x.name,25)]);
  status('正在转换导航台和航路点…');
  const stations=Array.from(all('d_vhfnavaids'));
  const extra=new Set(stations.filter(x=>{
    if(x.navaid_class?.[1]!=='I'||!x.airport_identifier)return false;
    const rw=getRwys(x.airport_identifier);
    return rw.length>0&&rw.every(v=>v.recordClass==='T'&&v.traffic_pattern==null);
  }));
  const protection=radio.protections(stations,extra);
  const zeroNdb=new Set();
  for(const x of stations){
    const id=x.airport_identifier||'', lat=x.navaid_latitude??x.dme_latitude,lon=x.navaid_longitude??x.dme_longitude;
    const key=[(extra.has(x)||radio.supplemental(x))?'T':'S',x.area_code,'D',' ',id,id?icao(id):'  ',x.navaid_identifier,x.icao_code];
    const cl=str(x.navaid_class,5);
    put('VHF_NAVAID',[...key,'1',x.navaid_frequency,cl,x.navaid_latitude,x.navaid_longitude,x.dme_ident||'',
      x.dme_latitude,x.dme_longitude,radio.trueStation(x)?'T0000':mag(x.station_declination),x.dme_elevation,radio.merit(x),
      scale(x.ilsdme_bias,10),num(protection.get(x),3),str(x.datum_code||'WGE',3),...radio.nameParts(x.navaid_name)]);
    planning('VHF_NAVAID',key,lat,lon);
    if(cl[1]!=='I')txt.nav(x,lat,lon,'VOR');
  }
  for(const t of ['db_enroute_ndbnavaids','pn_terminal_ndbnavaids']){
    for(const x of all(t)){
      const terminal=t==='pn_terminal_ndbnavaids';
      const {id,kind,section,subsection}=derive.ndbOwner(x,terminal);
      if(id&&!terminal)checks.enrouteNdbWithOwner++;
      if(!id&&terminal)checks.terminalNdbWithoutOwner++;
      const key=[kind,x.area_code,section,subsection,id,id?(airports.get(id)?.icao_code??x.icao_code):'  ',x.navaid_identifier,x.icao_code];
      if(x.magnetic_variation===0)zeroNdb.add([x.icao_code,x.navaid_identifier,x.navaid_latitude,x.navaid_longitude].join('|'));
      put('NDB_NAVAID',[...key,'1',x.navaid_frequency,str(x.navaid_class,5),x.navaid_latitude,x.navaid_longitude,
        scale(x.magnetic_variation,0.1),str(x.datum_code||'WGE',3),str(x.navaid_name,30).slice(0,30)]);
      planning('NDB_NAVAID',key,x.navaid_latitude,x.navaid_longitude);
      txt.nav(x,x.navaid_latitude,x.navaid_longitude,'NDB');
    }
  }
  const fixKey=(x,id)=>[x.icao_code,id].join('|');
  const declinations=new Map(stations.map(x=>[fixKey(x,x.navaid_identifier),x.station_declination]));
  const variations=new Map();
  for(const t of ['ea_enroute_waypoints','pc_terminal_waypoints']){
    for(const x of all(t)){
      if(t==='ea_enroute_waypoints')variations.set(fixKey(x,x.waypoint_identifier),x.magnetic_variation);
      const id=x.region_code,hasPlan=x.magnetic_variation!=null;
      const key=['S',x.area_code,...(id?['P',' ',str(id,4),icao(id),'C']:['E','A','ENRT','  ',' ']),x.waypoint_identifier,str(x.icao_code,2)];
      put('WAYPOINT',[...key,hasPlan?'1':'0',str(x.waypoint_type,3),str(x.waypoint_usage,2),x.waypoint_latitude,x.waypoint_longitude,
        scale(x.magnetic_variation,0.1),str(x.datum_code||'WGE',3),'   ',str(x.waypoint_name,25)]);
      if(hasPlan)planning('WAYPOINT',key,x.waypoint_latitude,x.waypoint_longitude);
      txt.fix(x);
    }
  }
  status('正在写入航路、等待和最低高度…');
  for(const x of all('ep_holdings')){
    const owner=getRwys(x.region_code);
    const custom=owner.length&&owner.every(r=>r.recordClass==='T');
    put('HOLDING_PATTERN',[custom?'T':'S',x.area_code,'E','P',str(x.region_code,4),icao(x.region_code),x.duplicate_identifier,x.waypoint_identifier,
      str(x.icao_code,2),...ref(x.waypoint_ref_table),'0',radio.holdingCourse(x,trueApts,zeroNdb),x.turn_direction,scale(x.leg_length,10),
      num(x.leg_time,2,10),x.minimum_altitude,x.maximum_altitude===99999?null:x.maximum_altitude,x.holding_speed,null,null,'   ',null,null,str(x.holding_name,25)]);
  }
  // At an area boundary DFDv2 splits the inbound and outbound halves.
  const airway=new Map();
  for(const x of all('er_enroute_airways')){
    const key=[x.route_identifier,x.seqno,x.waypoint_identifier,x.icao_code].join('|');
    const prev=airway.get(key);
    if(!prev){airway.set(key,x);continue;}
    const [end,start]=x.inbound_distance===0?[x,prev]:[prev,x];
    start.inbound_course=end.inbound_course;
    if(end.eu_ind==='Y')start.eu_ind='Y';
    start.boundary=({EEU:'2',SPA:'1'})[end.area_code]||end.area_code[0];
    airway.set(key,start);
  }
  const orderedAirways=Array.from(airway.values()).sort((a,b)=>sort(a.route_identifier,b.route_identifier)||a.seqno-b.seqno);
  for(let i=1;i<orderedAirways.length;i++)rules.markTrueLeg(orderedAirways[i-1],orderedAirways[i]);
  for(let i=1;i<orderedAirways.length;i++)rules.markInboundTrue(orderedAirways[i-1],orderedAirways[i]);
  if(available.has('tbl_eu_enroute_airway_restriction'))
    rules.markRestrictions(orderedAirways,all('eu_enroute_airway_restriction'),checks);
  for(let i=0;i<orderedAirways.length;i++){
    const x=orderedAirways[i],next=orderedAirways[i+1];
    if(next&&derive.trueExit(orderedAirways[i-1],x,next,variations.get(fixKey(x,x.waypoint_identifier)),
         declinations.get(fixKey(next,next.waypoint_identifier)))){
      x.trueOut=true;
      checks.additionalTrueExits++;
    }
    if(x.eu_ind==='Y')x.restricted=true;
    if(x.restricted)checks.restrictedFixes++;
    put('ENROUTE_AIRWAYS',['S',x.area_code,'E','R',x.route_identifier,x.seqno,x.waypoint_identifier,str(x.icao_code,2),
      ...ref(x.waypoint_ref_table),'0',str(x.waypoint_description_code,4),x.boundary||' ',x.route_type,x.flightlevel,str(x.direction_restriction),
      str(x.crusing_table_identifier,2),x.restricted?'Y':' ','    ','  ',null,null,null,scale(x.outbound_course,x.trueOut?0.01:0.1),
      num(x.inbound_distance,4,10),scale(x.inbound_course,x.trueIn?0.01:0.1),x.minimum_altitude1,x.minimum_altitude2,
      x.maximum_altitude===99999?null:x.maximum_altitude,'   ','   ',null,null,'  ']);
  }
  for(const x of all('tc_cruising_tables')){
    const levels=[];
    for(let n=1;n<=4;n++)for(const prefix of ['cruise_level_from','vertical_separation','cruise_level_to'])levels.push(num(x[prefix+n],5));
    put('CRUISING_TABLE',['S','T','C',x.cruise_table_identifier,String(x.seqno),num(x.course_from,4,10),num(x.course_to,4,10),x.mag_true,...levels]);
  }
  const deg=s=>Number(s.slice(1))*('SW'.includes(s[0])?-1:1);
  for(const x of all('as_grid_mora')){
    const vals=Array.from({length:30},(_,i)=>{const v=x['mora'+num(i+1,2)];return v!=null&&Number.isFinite(+v)?Number(v):null;});
    put('GRID_MORA',['S','A','S',deg(x.starting_latitude),deg(x.starting_longitude),str(x.quadrant_code),...vals]);
  }
  airway.clear();orderedAirways.length=0;
  const regular=new Set();
  for(const x of rows("SELECT DISTINCT airport_identifier,procedure_identifier FROM tbl_pf_iaps WHERE coalesce(ctl,'N')!='Y'"))
    regular.add(x.airport_identifier+'|'+x.procedure_identifier);
  const totals={D:0,E:0,F:0};
  for(const [kind,t,desc] of [['D','pd_sids','离场'],['E','pe_stars','进场'],['F','pf_iaps','进近']]){
    status('正在转换'+desc+'程序…');
    let legs=[];
    function flush(){
      if(!legs.length)return;
      const first=legs[0],id=first.airport_identifier,rw=codes(id),ctl=first.ctl==='Y';
      const names=ctl?circling(legs,rw).filter(p=>!regular.has(id+'|'+p)):[first.procedure_identifier];
      if(!names.length)names.push(first.procedure_identifier);
      const final=legs.find(z=>z.route_type!=='A')?.route_type;
      const approachQ=first.authorization_required==='Y'?'P':final==='R'?'J':
        ['I','L','T'].includes(final)?'D':' ';
      const expanded=[];
      for(const x of legs){
        for(const tr of parallels(x.transition_identifier,rw))expanded.push({x,tr});
      }
      if(kind==='E')txt.star(id,first.procedure_identifier,expanded,getRwys(id));
      expanded.sort((a,b)=>sort(a.x.route_type,b.x.route_type)||a.x.seqno-b.x.seqno||sort(a.tr,b.tr));
      for(const {x,tr} of expanded){
        const time=x.route_distance_holding_distance_time==='T';
        const dist=x.distance_time==null?'    ':time?'T'+num(x.distance_time,3,10):num(x.distance_time,4,10);
        const alt=x.altitude_description==='@'?' ':str(x.altitude_description);
        const qual=kind==='F'?approachQ:' ';
        for(const p of names){
          put('AIRPORT_PROCEDURE',[...arp(x),kind,p,x.route_type,tr,x.seqno,x.waypoint_identifier||'',
            str(x.waypoint_icao_code,2),...ref(x.waypoint_ref_table),'1',str(x.waypoint_description_code,4),
            str(x.turn_direction),x.rnp,x.path_termination,x.turn_direction&&['CF','VI','CI','VM','CR','VR','VA','CA'].includes(x.path_termination)?'Y':' ',str(x.recommended_navaid,4),str(x.recommended_navaid_icao_code,2),
            scale(x.arc_radius,1000),scale(x.theta,10),scale(x.rho,10),scale(x.course,x.course_flag==='T'?0.1:1),
            dist,...ref(x.recommended_navaid_ref_table),alt,' ',x.altitude1,x.altitude2,x.transition_altitude,
            num(x.speed_limit,3),x.vertical_angle,str(x.center_waypoint,5),x.center_waypoint_ref_table==='PG'?'A':'',
            str(x.center_waypoint_icao_code,2),...ref(x.center_waypoint_ref_table),str(x.gnss_fms_indication),
            x.speed_limit_description==='@'?' ':str(x.speed_limit_description),qual,kind==='F'?ctl?'C':'S':' ','   ']);
          totals[kind]++;
        }
      }
      legs=[];
    }
    for(const x of all(t,'airport_identifier,procedure_identifier,route_type,transition_identifier,seqno')){
      if(legs.length&&(x.airport_identifier!==legs[0].airport_identifier||x.procedure_identifier!==legs[0].procedure_identifier))flush();
      legs.push(x);
    }
    flush();
  }
  status('正在生成 FSiPanel 文本文件…');
  return {procedureRows:totals,text:txt.save(),checks};
}
module.exports={exportData,parallels,circling};
