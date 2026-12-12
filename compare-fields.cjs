'use strict';
// Optional post-conversion check. No converter imports and no database writes.
const {DatabaseSync}=require('node:sqlite');
const path=require('node:path');
const [actual,reference]=process.argv.slice(2);
if(!actual||!reference)throw Error('Usage: compare-fields.cjs <converted Navdata> <comparison Navdata>');
const open=dir=>new DatabaseSync(path.join(dir,'fsipanel.rom'),{readOnly:true});
const left=open(actual),right=open(reference);
const specs=[
  ['AIRPORT_LOCALIZER_AND_GLIDE_SLOPE','ARPT_IDENT RUNWAY_IDENT LOCALIZER_IDENT',
    'LOCALIZER_WIDTH GLIDE_SLOPE_HEIGHT_AT_LANDING_THLD GLIDE_SLOPE_ELEV'],
  ['RUNWAY','ARPT_IDENT RUNWAY_IDENT','LANDING_THLD_ELEV RUNWAY_MAG_BEARING'],
  ['NDB_NAVAID','NDB_IDENT NDB_ICAO_CODE NDB_FREQ NDB_LAT NDB_LON','ARPT_IDENT'],
  ['ENROUTE_AIRWAYS','ROUTE_IDENT SEQ_NR FIX_IDENT FIX_ICAO_CODE','OUTBOUND_MAG_COURSE INBOUND_MAG_COURSE EU_IND']
];
// Count multisets at each key. Identical NDB sites can have more than
// one row. Do not join them into a Cartesian product or discard duplicates.
function compare(table,keys,columns){
  const fields=columns.split(' '),n=keys.split(' ').length;
  const sql='SELECT '+(keys+' '+columns).split(' ').join(',')+' FROM '+table;
  function read(db){
    const query=db.prepare(sql),map=new Map();
    query.setReturnArrays(true);
    for(const row of query.iterate()){
      const key=JSON.stringify(row.slice(0,n));
      if(!map.has(key))map.set(key,[]);
      map.get(key).push(row.slice(n));
    }
    return map;
  }
  const a=read(left),b=read(right);
  const result={matched:0,onlyConverted:0,onlyReference:0,differences:Object.fromEntries(fields.map(f=>[f,0]))};
  for(const [key,rows] of a){
    const other=b.get(key)||[];
    b.delete(key);
    const count=Math.min(rows.length,other.length);
    result.matched+=count;
    result.onlyConverted+=rows.length-count;
    result.onlyReference+=other.length-count;
    if(!count)continue;
    for(let i=0;i<fields.length;i++){
      const values=other.map(r=>r[i]);
      let equal=0;
      for(const r of rows){
        const j=values.indexOf(r[i]);
        if(j>=0){values.splice(j,1);equal++;}
      }
      result.differences[fields[i]]+=count-equal;
    }
  }
  for(const rows of b.values())result.onlyReference+=rows.length;
  return result;
}
try{
  const report={};
  for(const spec of specs)report[spec[0]]=compare(...spec);
  console.log(JSON.stringify(report,null,2));
}finally{left.close();right.close();}
