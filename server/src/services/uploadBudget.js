const fs = require('node:fs');
const path = require('node:path');

function storageError(message, code = 'UPLOAD_STORAGE_LIMIT', status = 507) {
  return Object.assign(new Error(message), {code, status});
}
function directoryBytes(root) {
  let bytes=0;
  for (const entry of fs.readdirSync(root,{withFileTypes:true})) {
    const file=path.join(root,entry.name);
    if(entry.isSymbolicLink())throw storageError('Upload storage contains unsupported symbolic links');
    if(entry.isDirectory())bytes+=directoryBytes(file);
    else if(entry.isFile())bytes+=fs.statSync(file).size;
  }
  return bytes;
}
// Reservations cover raw files plus every bounded derived image until the route
// commits or rolls back. This is deliberately conservative and single-process.
function createUploadBudget({quotaBytes, minFreeBytes, maxConcurrent, usage, free}) {
  let reserved=0, active=0;
  return {
    acquire(bytes) {
      if(active>=maxConcurrent)throw storageError('Uploads are busy; retry later','UPLOAD_BUSY',503);
      if(usage()+reserved+bytes>quotaBytes || free()-reserved-bytes<minFreeBytes)throw storageError('Insufficient upload storage; contact the administrator');
      active++;reserved+=bytes;let released=false;
      return ()=>{if(!released){released=true;active--;reserved-=bytes;}};
    },
    get active(){return active;},get reserved(){return reserved;}
  };
}
module.exports={createUploadBudget,directoryBytes,storageError};
