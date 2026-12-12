'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {validity,convert}=require('./Convert.cjs');
const {circling,parallels}=require('./tables.cjs');
const {starLine,arcPoints}=require('./text.cjs');
const makeLookup=require('./fir.cjs');
test('AIRAC validity across calendar years without a sidecar',()=>{
  assert.deepEqual(validity('2412200127').map(x=>x.toISOString().slice(0,10)),['2026-12-24','2027-01-20']);
  assert.throws(()=>validity('1300290026'));
});
test('Parallel runway expansion excludes water or unlettered strips',()=>{
  assert.deepEqual(parallels('RW08B',['RW08','RW08L','RW08R','RW08W','RW26R']),['RW08L','RW08R']);
  assert.deepEqual(parallels(null,[]),['']);
});
test('A threshold fix scopes a circling approach',()=>{
  const x={procedure_identifier:'RNVA',route_type:'R',waypoint_identifier:'RW11L',waypoint_ref_table:'PG'};
  assert.deepEqual(circling([x],['RW11L','RW29R']),['R11LA']);
  assert.deepEqual(circling([{...x,waypoint_ref_table:'PC'}],['RW12','RW30']),['R12-A','R30-A']);
});
test('Date line FIR excludes Greenwich',()=>{
  const contains=makeLookup(()=>[[1,179],[-1,179],[-1,-179],[1,-179]].map(([lat,lon])=>({
    fir_uir_indicator:'F',fir_uir_identifier:'TEST',fir_uir_address:'Z',fir_uir_latitude:lat,fir_uir_longitude:lon})));
  for(const lon of [179.5,-179.5]) assert.equal(contains(0,lon)[0],'TEST');
  assert.equal(contains(0,0)[0],'');
});
test('Fly-over fix occupies fixed columns',()=>{
  const line=starLine('DEMO1','12',{path_termination:'TF',waypoint_identifier:'ALPHA',
    waypoint_description_code:'EY  ',altitude1:5000,altitude_description:'+',waypoint_latitude:-10,waypoint_longitude:12});
  assert.equal(line.length,85);
  assert.equal(line.slice(38,48),'5000+  12 ');
  assert.equal(line.slice(83),'FO');
});
test('Arc crossing north interpolates in the requested turn direction',()=>{
  const a=arcPoints({recommended_navaid_latitude:1,recommended_navaid_longitude:2,course:345,theta:15,turn_direction:'R',rho:12},new Map());
  assert.deepEqual(a.map(x=>x.waypoint_identifier),['D355L','D005L']);
});
test('An invalid input is read only and cannot create a final directory',()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'fsi-test-'));
  const bad=path.join(dir,'bad.s3db');
  try {
    fs.writeFileSync(bad,'not SQLite');
    assert.throws(()=>convert(bad,dir));
    assert.equal(fs.readFileSync(bad,'utf8'),'not SQLite');
    assert.deepEqual(fs.readdirSync(dir),['bad.s3db']);
  } finally {fs.unlinkSync(bad);fs.rmdirSync(dir);}
});

const rules=require('./rules.cjs');
const {daylight,offsetCode}=require('./zones.cjs');
const {TextFiles}=require('./text.cjs');
test('Reciprocal ILS recognition keeps parallel and water runways separate',()=>{
  const runways=['RW09L','RW09W','RW27R'].map(runway_identifier=>({
    runway_identifier,traffic_pattern:null,runway_lights:'N',threshold_crossing_height:50,surface_code:'WATE'}));
  runways[2].llz_identifier='TEST';
  const ap={country_3letter:'USA',time_zone:'S00'};
  assert.equal(rules.runwayClass(runways[0],ap,runways),'T');
  assert.equal(rules.runwayClass(runways[1],ap,runways),'F');
});
test('Do not erase a supplied width that differs from nominal or has an ambiguous source',()=>{
  const x={llz_width:4.01,llz_position:1000};
  const rw={runway_length:9000};
  const ap={country_3letter:'FRA',airport_type:'C'};
  assert.equal(rules.locWidth(x,rw,ap),0);
  assert.equal(rules.locWidth({...x,llz_width:4.03},rw,ap),403);
  assert.equal(rules.locWidth(x,rw,{...ap,country_3letter:'USA'}),401);
  assert.equal(rules.locWidth(x,null,ap),401);
  assert.equal(rules.locWidth({...x,llz_position_reference:'-'},rw,ap),401);
});
test('An offset of 100 metres can be genuine',()=>{
  const rw={runway_length:10000,runway_true_bearing:0,runway_latitude:0,runway_longitude:0};
  const ant={llz_position:328,llz_latitude:10328*0.3048/6371008.771415059*180/Math.PI,llz_longitude:0};
  assert.equal(rules.locPosition(ant,rw),328);
  assert.equal(rules.locPosition({...ant,llz_latitude:0.04},rw),null);
});
test('Two high-latitude bearings must support true course encoding',()=>{
  const a={route_identifier:'X',waypoint_latitude:74,waypoint_longitude:0,inbound_distance:10,outbound_course:360};
  const b={route_identifier:'X',waypoint_latitude:75,waypoint_longitude:0,inbound_course:345};
  rules.markTrueLeg(a,b);
  assert.ok(!a.trueOut&&!b.trueIn);
  b.inbound_course=360;
  rules.markTrueLeg(a,b);
  assert.ok(a.trueOut&&b.trueIn);
});
test('Fixed distance and anchor rules preserve the proper coordinates',()=>{
  const x={route_type:'2',waypoint_identifier:'FIX',waypoint_latitude:4,waypoint_longitude:5,
    recommended_navaid:'DME',recommended_navaid_latitude:8,recommended_navaid_longitude:9,
    altitude1:3000,altitude_description:'+',distance_time:12.5,course:180,path_termination:'FC'};
  const line=starLine('TEST','18',x);
  assert.equal(line.slice(16,38).trim(),'FIX   /T180/UD12.5');
  assert.equal(line.slice(58,70).trim(),'4.000000');
  const txt=new TextFiles('.');
  txt.star('TEST','DEMO',[{x:{...x,path_termination:'FD'},tr:'RW18T'}],[]);
  const p=txt.stars.get('TEST')[0];
  assert.equal(p.head.slice(31),'18');
  assert.equal(p.body.length,2);
  assert.equal(p.body[0].slice(38,45).trim(),'---');
  assert.equal(p.body[1].slice(38,45).trim(),'3000+');
  assert.equal(p.body[1].slice(58,70).trim(),'8.000000');
});
test('UTC offsets, seasonal changes and missing metadata',()=>{
  assert.equal(offsetCode('R30'),-330);
  assert.equal(offsetCode('E30'),330);
  assert.equal(offsetCode('Z00'),0);
  const season=daylight(2026);
  assert.equal(season({country_3letter:'CHN',time_zone:'H00'}),'N');
  assert.equal(season({country_3letter:'GBR',time_zone:'Z00'}),'Y');
  assert.equal(season({country_3letter:'GBR',time_zone:null}),' ');
});

test('Restriction ranges include endpoints in either direction and stop at route breaks',()=>{
  const route=['ABC','DEF','GHI','JKL'].map((waypoint_identifier,seqno)=>({
    route_identifier:'X1',icao_code:'AA',waypoint_ref_table:'EA',waypoint_identifier,seqno,inbound_distance:20}));
  const r={route_identifier:'X1',start_waypoint_identifier:'GHI',end_waypoint_identifier:'ABC',
    start_waypoint_icao_code:'AA',end_waypoint_icao_code:'AA',start_waypoint_ref_table:'EA',end_waypoint_ref_table:'EA'};
  rules.markRestrictions(route,[r]);
  assert.deepEqual(route.map(x=>!!x.restricted),[true,true,true,false]);
  for(const x of route)delete x.restricted;
  route[1].inbound_distance=0;
  rules.markRestrictions(route,[r]);
  assert.ok(route.every(x=>!x.restricted));
  route[1].inbound_distance=20;
  rules.markRestrictions(route.concat({...route[2],seqno:5}),[r]);
  rules.markRestrictions(route,[{...r,start_waypoint_icao_code:'ZZ'}]);
  assert.ok(route.every(x=>!x.restricted));
});
test('True arrival at a high latitude transition requires independent outbound evidence',()=>{
  const a={route_identifier:'X1',area_code:'CAN',waypoint_latitude:59,waypoint_longitude:12,inbound_distance:240};
  const b={...a,waypoint_latitude:63,inbound_course:360};
  rules.markInboundTrue(a,b);
  assert.ok(!b.trueIn);
  b.trueOut=true;
  rules.markInboundTrue(a,b);
  assert.ok(b.trueIn);
  b.trueIn=false;b.inbound_course=12;
  rules.markInboundTrue(a,b);
  assert.ok(!b.trueIn);
});
test('Military stations retain ambiguous widths and any non-nominal width',()=>{
  const x={llz_width:4.01,llz_position:1000,llz_identifier:'DE'};
  const rw={runway_length:9000},ap={airport_type:'M',country_3letter:'FRA'};
  assert.equal(rules.locWidth(x,rw,ap),0);
  assert.equal(rules.locWidth({...x,llz_identifier:'IABC'},rw,ap),401);
  assert.equal(rules.locWidth({...x,llz_width:4.02},rw,ap),402);
});
test('MSA and approach must corroborate a unique nearby airport VOR',()=>{
  const ap={airport_identifier:'QABC',airport_type:'C',ifr_capability:'Y',airport_ref_latitude:10,airport_ref_longitude:179.99};
  const nav={navaid_identifier:'ABC',icao_code:'QA',navaid_class:'VDH  ',lat:10,lon:-179.99};
  const src={tbl_ps_airport_msa:[{...ap,msa_center:'ABC',msa_center_icao_code:'QA'}],
    tbl_pf_iaps:[{...ap,route_type:'V',recommended_navaid:'ABC',recommended_navaid_icao_code:'QA'}],
    tbl_d_vhfnavaids:[nav]};
  const lookup=()=>rules.airportNavaids(sql=>src[sql.match(/FROM (tbl_\w+)/)[1]]||[])(ap);
  assert.equal(lookup(),nav);
  src.tbl_d_vhfnavaids.push({...nav,navaid_identifier:'DEF'});
  assert.equal(lookup(),undefined);
  src.tbl_d_vhfnavaids.pop();src.tbl_pf_iaps.length=0;
  assert.equal(lookup(),undefined);
});

const radio=require('./radio.cjs');
function beacon(lat,lon=0,freq=115.1,cl='VDH  '){
  return {dme_latitude:lat,dme_longitude:lon,navaid_frequency:freq,navaid_class:cl};
}
test('Only DME positions and matching channels determine protection distance',()=>{
  const a=beacon(0),b=beacon(1),c=beacon(3),d=beacon(0.1,0,115.15),e=beacon(.25,0,115.1,'V H  ');
  a.navaid_latitude=5;b.navaid_latitude=6;
  const m=radio.protections([d,c,b,a,e]);
  assert.deepEqual([a,b,c,d,e].map(x=>m.get(x)),[60,60,120,undefined,undefined]);
});
test('Nearest distinct transponder across date line and protection cutoff',()=>{
  const a=beacon(0,179),b=beacon(0,-179),copy=beacon(0,179),c=beacon(0,0);
  const m=radio.protections([a,b,copy,c]);
  assert.equal(m.get(a),120);
  assert.equal(m.get(copy),120);
  assert.ok(!m.has(c));
  assert.equal(radio.protections([a,beacon(0,169)]).get(a),600);
});
test('Supplemental stations never replace a regular frequency pair',()=>{
  const a=beacon(0),b=beacon(1),c=beacon(.25);
  const m=radio.protections([a,b,c],new Set([c]));
  assert.deepEqual([m.get(a),m.get(b),m.get(c)],[60,60,15]);
});
test('VHF fixed width name and tail columns',()=>{
  assert.deepEqual(radio.nameParts('A'.repeat(25)+'BCDXY'),['A'.repeat(25),'X','Y']);
  assert.deepEqual(radio.nameParts('RADIO'),['RADIO'.padEnd(25),' ',' ']);
});
test('Polar true zero and a nonzero declination are distinct',()=>{
  const x={...beacon(72),area_code:'CAN',station_declination:0};
  assert.equal(radio.trueStation(x),true);
  assert.equal(radio.trueStation({...x,station_declination:-2}),false);
  assert.equal(radio.trueStation({...x,dme_latitude:44}),false);
});
test('Holding course follows terminal or polar evidence only',()=>{
  const x={region_code:'ENRT',icao_code:'CY',waypoint_latitude:68,waypoint_longitude:-80,
    waypoint_identifier:'XX',inbound_holding_course:290};
  assert.equal(radio.holdingCourse(x,new Set(),new Set()),290);
  assert.equal(radio.holdingCourse(x,new Set(),new Set(['CY|XX|68|-80'])),29);
  assert.equal(radio.holdingCourse({...x,region_code:'TEST'},new Set(['TEST']),new Set()),29);
});
test('Cross-border encoding requires matching departure and arrival tangents',()=>{
  const x={area_code:'CAN',boundary:'U',route_identifier:'A1',inbound_distance:60,icao_code:'K1',
    waypoint_latitude:49,waypoint_longitude:-94,outbound_course:360};
  const y={...x,icao_code:'CY',waypoint_latitude:50,inbound_course:359};
  rules.markTrueLeg(x,y);
  assert.ok(!x.trueOut&&!y.trueIn);
  y.inbound_course=360;
  rules.markTrueLeg(x,y);
  assert.ok(x.trueOut&&y.trueIn);
});
test('Airport summary honors hard surface while retaining the longer grass strip',()=>{
  const strips=[{surface_code:'BITU',runway_length:3000},{surface_code:'GRAS',runway_length:4000}];
  assert.equal(rules.reportedLength({longest_runway_surface_code:'H'},strips,4000),3000);
  assert.equal(rules.reportedLength({},strips,4000),4000);
  assert.equal(strips[1].runway_length,4000);
});
test('Airport VOR name alone is insufficient without route and procedure corroboration',()=>{
  const ap={airport_identifier:'QXXX',ata_iata_code:'XXX',airport_name:'NORTH INTL',airport_type:'C',
    ifr_capability:'Y',airport_ref_latitude:10,airport_ref_longitude:30};
  const nav={navaid_identifier:'ABC',navaid_name:'NORTH',icao_code:'QA',navaid_class:'VDH  ',lat:10,lon:30};
  const src={tbl_ps_airport_msa:[{...ap,msa_center:'ABC',msa_center_icao_code:'QA'}],
    tbl_pf_iaps:[{...ap,route_type:'V',recommended_navaid:'ABC',recommended_navaid_icao_code:'QA'}],
    tbl_d_vhfnavaids:[nav],tbl_pd_sids:[{id:'QXXX',ident:'ABC',ic:'QA'}]};
  const lookup=()=>rules.airportNavaids(sql=>src[sql.match(/FROM (tbl_\w+)/)[1]]||[])(ap);
  assert.equal(lookup(),undefined);
  src.tbl_er_enroute_airways=[{waypoint_identifier:'ABC',icao_code:'QA'}];
  assert.equal(lookup(),nav);
});

const derive=require('./seven.cjs');
test('Only reconsider nominal sectors with supporting geometry',()=>{
  const r={runway_length:10000,runway_latitude:0,runway_longitude:0,runway_true_bearing:90,displaced_threshold_distance:500};
  const x={llz_position:1000,llz_latitude:0,llz_longitude:10500*0.3048/6378137*180/Math.PI};
  const nominal=Math.round(Math.atan(350/11000)*36000/Math.PI);
  const ap={country_3letter:'USA'};
  assert.equal(derive.width(nominal,x,r,ap),0);
  assert.equal(derive.width(nominal+1,x,r,ap),nominal+1);
  assert.equal(derive.width(nominal,{...x,llz_position_reference:'+'},r,ap),nominal);
  assert.equal(derive.width(nominal,{...x,llz_longitude:null},r,ap),nominal);
  assert.equal(derive.width(nominal,x,{...r,displaced_threshold_distance:0},ap),nominal);
});
test('Two ILS angles on one runway use station-specific threshold constraints',()=>{
  const r={landing_threshold_elevation:100,threshold_crossing_height:52};
  const x={airport_identifier:'TEST',runway_identifier:'RW09',llz_identifier:'IA',gs_angle:3.2,gs_position:1000,gs_elevation:100};
  const y={...x,gs_angle:3,llz_identifier:'IB'};
  const leg={airport_identifier:'TEST',waypoint_identifier:'RW09',recommended_navaid:'IA',altitude1:156,vertical_angle:-3.2};
  const evaluate=(...legs)=>derive.heights([x,y],legs);
  assert.equal(evaluate(leg)(x,r),56);
  assert.equal(evaluate(leg)(y,r),52);
  assert.equal(evaluate(leg,{...leg,altitude1:155})(x,r),52);
  assert.equal(evaluate({...leg,vertical_angle:-3})(x,r),52);
  assert.equal(evaluate(leg)({...x,gs_elevation:120},r),52);
  assert.equal(evaluate(leg)({...x,gs_angle:null},r),null);
});
test('Reciprocal elevation uses percent gradient only on known baselines and preserves zero',()=>{
  const v={runway_identifier:'RW18L',runway_length:5000,runway_gradient:0.2,displaced_threshold_distance:0};
  const peer={...v,runway_identifier:'RW36R',landing_threshold_elevation:110,runway_gradient:-0.2};
  assert.equal(derive.runway(v,[peer],{},false).elevation,100);
  assert.equal(derive.runway({...v,landing_threshold_elevation:0},[peer],{},false).elevation,0);
  assert.equal(derive.runway({...v,displaced_threshold_distance:50},[peer],{},false).elevation,null);
});
test('Runway reference, variation sign and wraparound',()=>{
  const v={runway_true_bearing:358},ap={magnetic_variation:-5};
  assert.equal(derive.runway(v,[],ap,false).brg,3);
  assert.equal(derive.runway(v,[],ap,true).brg,358);
  assert.equal(derive.runway({...v,course_flag:'M',runway_magnetic_bearing:4},[],ap,true).brg,4);
  assert.equal(derive.runway(v,[],{},false).brg,null);
});
test('An enroute NDB can have an owner without becoming a terminal NDB',()=>{
  const x={airport_identifier:'TEST',icao_code:'TE'};
  assert.deepEqual(derive.ndbOwner(x,false),{id:'TEST',section:'D',subsection:'B',kind:'T'});
  assert.equal(derive.ndbOwner(x,true).section,'P');
  assert.equal(derive.ndbOwner({icao_code:'TE'},false).id,'');
});
test('Only an aligned high-level outbound leg qualifies, independent of arrival tagging',()=>{
  const a={route_identifier:'J1',route_type:'O',flightlevel:'H',waypoint_ref_table:'EA',
    inbound_course:90,outbound_course:90,inbound_distance:60,waypoint_latitude:0,waypoint_longitude:179};
  const b={...a,waypoint_longitude:-180,waypoint_ref_table:'D ',inbound_distance:0};
  assert.equal(derive.trueExit(a,a,b,-3,-3),true);
  assert.equal(derive.trueExit(a,{...a,flightlevel:'L'},b,-3,-3),false);
  assert.equal(derive.trueExit(a,a,b,0,-3),false);
  assert.equal(derive.trueExit(a,a,{...b,waypoint_latitude:1},-3,-3),false);
  assert.equal(b.trueIn,undefined);
});
test('Restriction coordinates resolve duplicated endpoint IDs without spanning breaks',()=>{
  const a={route_identifier:'X',waypoint_identifier:'ABC',icao_code:'AA',waypoint_ref_table:'EA',waypoint_latitude:1,waypoint_longitude:1,seqno:1,inbound_distance:0};
  const legs=[a,{...a,waypoint_latitude:2,seqno:2,inbound_distance:4},{...a,waypoint_identifier:'DEF',seqno:3}];
  const row={route_identifier:'X',start_waypoint_identifier:'ABC',start_waypoint_icao_code:'AA',start_waypoint_ref_table:'EA',
    start_waypoint_latitude:2,start_waypoint_longitude:1,end_waypoint_identifier:'DEF',end_waypoint_icao_code:'AA',end_waypoint_ref_table:'EA'};
  const checks={restrictionRecords:0,matchedRestrictions:0};
  rules.markRestrictions(legs,[{...row,start_waypoint_latitude:1},row],checks);
  assert.deepEqual(legs.map(x=>!!x.restricted),[false,true,true]);
  assert.deepEqual(checks,{restrictionRecords:2,matchedRestrictions:1});
});

test('Installer has six files, a cycle-specific name and valid checksum',()=>{
  const crypto=require('node:crypto'),{pack}=require('./pack.cjs');
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'fsi-pack-'));
  try{
    const dir=path.join(root,'Navdata');
    fs.mkdirSync(dir);
    fs.writeFileSync(path.join(dir,'cycle.json'),JSON.stringify({cycle:'2701',validityPeriod:'2026-12-24/2027-01-20'}));
    for(const name of ['cycle_info.txt','fsipanel.rom','ints.txt','navs.txt'])fs.writeFileSync(path.join(dir,name),'fixture');
    assert.throws(()=>pack(dir));
    assert.deepEqual(fs.readdirSync(root),['Navdata']);
    fs.writeFileSync(path.join(dir,'stars.txt'),'fixture');
    const out=pack(dir),data=fs.readFileSync(out);
    assert.equal(path.basename(out),'FSIPANEL_2701.exe');
    assert.equal(data.toString('ascii',0,2),'MZ');
    assert.equal(data.readUInt16LE(data.length-122+10),6);
    assert.equal(data.subarray(-100,-64).toString(),'FSINAV01|2701|2026-12-24/2027-01-20|');
    assert.equal(data.subarray(-64).toString(),crypto.createHash('sha256').update(data.subarray(0,-64)).digest('hex'));
    assert.throws(()=>pack(dir),/already exists/);
  }finally{fs.rmSync(root,{recursive:true,force:true});}
});
