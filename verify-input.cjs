'use strict';
// Optional audit harness. Run this entry point in a separate Node process.
// It observes opens via node:sqlite and forbids attaching extra databases.
const path=require('node:path'),fs=require('node:fs'),assert=require('node:assert/strict');
const sqlite=require('node:sqlite'),{DatabaseSync,constants}=sqlite;
const [input,output]=process.argv.slice(2);
if(!input||!output)throw Error('Usage: verify-input.cjs source.s3db output-folder');
const source=path.resolve(input),root=path.resolve(output);
const opened=[];
const denyAttach=action=>action===constants.SQLITE_ATTACH?constants.SQLITE_DENY:constants.SQLITE_OK;
sqlite.DatabaseSync=class AuditedDB extends DatabaseSync{
  constructor(file,options){
    const target=path.resolve(file);
    const sourceOK=opened.length===0&&target===source&&options?.readOnly===true;
    const parts=path.relative(root,target).split(path.sep);
    const destOK=opened.length===1&&parts.length===3&&/^FSiPanel-[0-9]+-[a-zA-Z0-9_-]+$/.test(parts[0])&&
      parts[1]==='incomplete'&&parts[2]==='fsipanel.rom'&&!fs.existsSync(target);
    if(!sourceOK&&!destOK)throw Error('Unapproved SQLite path: '+target);
    super(target,options??{});
    this.setAuthorizer(denyAttach);
    if(sourceOK)assert.throws(()=>this.exec("ATTACH ':memory:' AS audit_probe"),/not authorized/i);
    opened.push(target);
    console.log('SQLITE_OPEN '+(sourceOK?'read-only ':'new ')+target);
  }
};
assert.throws(()=>new sqlite.DatabaseSync(path.join(root,'other.sqlite'),{readOnly:true}),/Unapproved SQLite path/);
const {convert}=require('./Convert.cjs');
const target=convert(source,root);
assert.equal(opened.length,2);
assert.equal(opened[0],source);
assert.equal(path.dirname(path.dirname(opened[1])),path.dirname(target));
console.log('AUDIT_OK input=1 output=1 attach=denied');
