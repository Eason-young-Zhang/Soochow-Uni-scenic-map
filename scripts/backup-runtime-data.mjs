#!/usr/bin/env node
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { createRuntimeBackup, verifyRuntimeBackup, restoreRuntimeBackup } from './lib/runtime-backup.mjs';
const repoRoot=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const require=createRequire(new URL('../server/package.json',import.meta.url));
const args=process.argv.slice(2);
try {
  if(args.includes('--help')) {
    console.log('Backup: node scripts/backup-runtime-data.mjs --out NEW_DIRECTORY [--db FILE --uploads DIR --test-pic DIR]\nVerify: ... --verify BACKUP_DIRECTORY\nRestore: ... --restore BACKUP_DIRECTORY --out NEW_DIRECTORY [--allow-incomplete]\nDefaults resolve actual server config. Stop writers for release backups. Never copies .env/logs or overwrites a destination.');
  } else {
    const options={};
    for(let i=0;i<args.length;i++) {
      const key=args[i];
      if(key==='--allow-incomplete'){options[key]=true;continue;}
      if(!['--out','--db','--uploads','--test-pic','--verify','--restore'].includes(key)||!args[i+1]||args[i+1].startsWith('--'))throw new Error('Invalid arguments; use --help');
      options[key]=args[++i];
    }
    if(options['--verify'] && options['--restore'])throw new Error('Select verify or restore, not both');
    let report;
    if(options['--verify'])report=verifyRuntimeBackup(options['--verify']);
    else if(options['--restore']) {
      if(!options['--out'])throw new Error('--out NEW_DIRECTORY is required');
      report=restoreRuntimeBackup({backupDir:options['--restore'],outDir:options['--out'],allowIncomplete:options['--allow-incomplete']});
    } else {
      if(!options['--out'])throw new Error('--out NEW_DIRECTORY is required');
      const config=require('../server/src/config');
      report=await createRuntimeBackup({dbPath:options['--db']||config.dbPath,uploadDir:options['--uploads']||config.uploadDir,testPicDir:options['--test-pic']||path.join(repoRoot,'TestPic'),outDir:options['--out']});
    }
    console.log(JSON.stringify(report,null,2));
    if(!report.coverageComplete)process.exitCode=2;
  }
} catch(error) {console.error(error.message);process.exitCode=1;}
