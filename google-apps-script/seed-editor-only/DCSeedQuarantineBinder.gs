// EDITOR ONLY. Requires DCSeedEditor.gs and compiled DCSeedParser.gs.
// Not a public endpoint. Never changes a sheet, sharing, master pointer or operations.
function dcSeedBindReviewedQuarantine() {
  var lock=LockService.getScriptLock();lock.waitLock(30000);
  try {
    var props=PropertiesService.getScriptProperties(),loaded=dcSeedReadPinnedCatalog_();
    if(!loaded.ok)return loaded;
    if(String(props.getProperty('DC_SEED_QUARANTINE_BIND_APPROVED')||'').trim()!=='1')return{ok:false,code:'EXPLICIT_QUARANTINE_BIND_APPROVAL_REQUIRED'};
    if(String(props.getProperty('DC_SEED_QUARANTINE_ENABLED')||'0').trim()!=='0')return{ok:false,code:'QUARANTINE_MODE_MUST_BE_OFF'};
    var sourceSha=loaded.sourceSha,expectedSource=String(props.getProperty('DC_SEED_EXPECTED_SOURCE_SHA')||'');
    var expectedReview=String(props.getProperty('DC_SEED_EXPECTED_QUARANTINE_REVIEW_SHA')||'');
    var expectedGid=String(props.getProperty('DC_SEED_EXPECTED_QUARANTINE_REVIEW_GID')||'');
    if(sourceSha!==expectedSource||!/^[a-f0-9]{64}$/.test(sourceSha)||!/^[a-f0-9]{64}$/.test(expectedReview)||!/^\d+$/.test(expectedGid))return{ok:false,code:'EXPLICIT_QUARANTINE_REVIEW_HASH_REQUIRED',sourceSha:sourceSha};
    var readTable=function(){
      var book=configuredCatalogSpreadsheet_(),sheet=book.getSheetByName('DC Quarantine Review');
      if(!sheet||String(sheet.getSheetId())!==expectedGid)return null;
      return sheet.getDataRange().getDisplayValues();
    };
    var grid=readTable(),header=['catalog','sku','reason','sourceRefsJSON'];
    if(!Array.isArray(grid)||grid.length<2||grid.length>1001||JSON.stringify(grid[0])!==JSON.stringify(header))return{ok:false,code:'QUARANTINE_REVIEW_TAB_INVALID'};
    var reviewSha=masterHash_(JSON.stringify(grid));
    if(reviewSha!==expectedReview)return{ok:false,code:'QUARANTINE_REVIEW_TAB_CHANGED',reviewSha:reviewSha};
    var entries=[];
    for(var i=1;i<grid.length;i++){
      var r=grid[i];
      if(!Array.isArray(r)||r.length!==4||r.some(function(v){return typeof v!=='string'||!v.trim();})||r[1]!==r[1].trim())return{ok:false,code:'QUARANTINE_REVIEW_ROW_INVALID'};
      var refs;try{refs=JSON.parse(r[3]);}catch(err){return{ok:false,code:'QUARANTINE_REVIEW_ROW_INVALID'};}
      if(!Array.isArray(refs)||refs.some(function(v){return typeof v!=='string';}))return{ok:false,code:'QUARANTINE_REVIEW_ROW_INVALID'};
      entries.push({catalog:r[0],sku:r[1].toUpperCase(),reason:r[2],sourceRefs:refs.sort()});
    }
    entries.sort(function(a,b){return a.catalog<b.catalog?-1:a.catalog>b.catalog?1:a.sku<b.sku?-1:a.sku>b.sku?1:0;});
    var manifest={version:1,sourceSha256:sourceSha,entries:entries},raw=JSON.stringify(manifest);
    var parsed=DCSeedParser.prepareQuarantinedSeed(loaded.rows,manifest,sourceSha,masterHash_);
    if(!parsed.ok||!parsed.bundle||!parsed.quarantineSummary)return{ok:false,code:'QUARANTINE_CATALOG_VALIDATION_FAILED',issues:parsed.issues,counts:parsed.counts};
    var sha=masterHash_(raw);
    if(sha!==parsed.quarantineSummary.manifestSha256)return{ok:false,code:'QUARANTINE_CANONICAL_HASH_MISMATCH'};
    var codepoints=Array.from(raw),parts=[];
    for(var i=0;i<codepoints.length;i+=1800){var part=codepoints.slice(i,i+1800).join('');if(Utilities.newBlob(part,'text/plain').getBytes().length>8000)return{ok:false,code:'QUARANTINE_PART_TOO_LARGE'};parts.push(part);}
    if(!parts.length||parts.length>32)return{ok:false,code:'QUARANTINE_PART_COUNT_INVALID'};
    // Independent source and reviewed-tab recheck before one batch property write.
    var latest=dcSeedReadPinnedCatalog_(),latestGrid=readTable();
    if(!latest.ok||latest.sourceSha!==sourceSha||!latestGrid||masterHash_(JSON.stringify(latestGrid))!==reviewSha||masterPointer_())return{ok:false,code:'QUARANTINE_SOURCE_OR_REVIEW_CHANGED'};
    var update={'DC_SEED_QUARANTINE_MANIFEST_PARTS':String(parts.length)};
    parts.forEach(function(part,i){update['DC_SEED_QUARANTINE_MANIFEST_'+(i+1)]=part;});
    props.setProperties(update,false);
    if(String(props.getProperty('DC_SEED_QUARANTINE_MANIFEST_PARTS')||'')!==String(parts.length)||parts.some(function(part,i){return props.getProperty('DC_SEED_QUARANTINE_MANIFEST_'+(i+1))!==part;}))return{ok:false,code:'QUARANTINE_BIND_NOT_VERIFIED'};
    // Intentionally neither enables quarantine nor approves/commits/publishes the master.
    var result={ok:true,sourceSha:sourceSha,reviewSha:reviewSha,manifestSha256:sha,parts:parts.length,counts:parsed.quarantineSummary.counts,excludedSourceRows:parsed.quarantineSummary.excludedSourceRows,modeEnabled:false,masterPublished:false};
    Logger.log(JSON.stringify(result));return result;
  }catch(err){var failure={ok:false,code:'QUARANTINE_BIND_FAILED'};Logger.log(JSON.stringify(failure));return failure;}
  finally{lock.releaseLock();}
}
