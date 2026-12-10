import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const frontendRoot = path.resolve(__dirname, '..', '..');

function readSource(relPath) {
  const fullPath = path.join(frontendRoot, relPath);
  return fs.readFileSync(fullPath, 'utf8');
}

test('RT-1: App.tsx shares roomId via sharedRoomId state across navigation callbacks and ThreeSectionPlatform', () => {
  const appSrc = readSource('src/App.tsx');
  const threeSectionSrc = readSource('src/components/ThreeSectionPlatform.tsx');

  // App.tsx declares sharedRoomId state
  assert.match(
    appSrc,
    /const\s+\[\s*sharedRoomId\s*,\s*setSharedRoomId\s*\]\s*=\s*useState<string>\(\s*['"]['"]\s*\)/,
    'App.tsx must declare [sharedRoomId, setSharedRoomId] state'
  );

  // App.tsx does not hardcode local_acc_961_7279 as initial selectedProfileAccountId
  assert.doesNotMatch(
    appSrc,
    /useState<string>\(\s*['"]local_acc_961_7279['"]\s*\)/,
    'App.tsx must not hardcode local_acc_961_7279 as initial selectedProfileAccountId'
  );

  // App.tsx passes initialRoomId={sharedRoomId} and onRoomChange={setSharedRoomId} to ThreeSectionPlatform
  const initialRoomMatches = appSrc.match(/initialRoomId=\{sharedRoomId\}/g) || [];
  const onRoomChangeMatches = appSrc.match(/onRoomChange=\{setSharedRoomId\}/g) || [];
  assert.ok(
    initialRoomMatches.length >= 2,
    `Expected ThreeSectionPlatform in App.tsx to receive initialRoomId={sharedRoomId} in both views, found ${initialRoomMatches.length}`
  );
  assert.ok(
    onRoomChangeMatches.length >= 2,
    `Expected ThreeSectionPlatform in App.tsx to receive onRoomChange={setSharedRoomId} in both views, found ${onRoomChangeMatches.length}`
  );

  // onOpenRoom calls setSharedRoomId(String(roomId)) instead of discarding roomId
  assert.match(
    appSrc,
    /onOpenRoom=\{\(\s*roomId[\s\S]*?\)\s*=>\s*\{[\s\S]*?setSharedRoomId\(\s*String\(\s*roomId\s*\)\s*\)/,
    'onOpenRoom in App.tsx must call setSharedRoomId(String(roomId))'
  );

  // onNavigateToRoom calls setSharedRoomId(String(roomId)) instead of discarding roomId
  assert.match(
    appSrc,
    /onNavigateToRoom=\{\(\s*roomId\s*\)\s*=>\s*\{[\s\S]*?setSharedRoomId\(\s*String\(\s*roomId\s*\)\s*\)/,
    'onNavigateToRoom in App.tsx must call setSharedRoomId(String(roomId))'
  );

  // ThreeSectionPlatform accepts and forwards initialRoomId & onRoomChange to LiveRoomManagerSection
  assert.match(threeSectionSrc, /initialRoomId\?:\s*string;/, 'ThreeSectionPlatform props must include initialRoomId');
  assert.match(
    threeSectionSrc,
    /onRoomChange\?:\s*\(\s*roomId:\s*string\s*\)\s*=>\s*void;/,
    'ThreeSectionPlatform props must include onRoomChange'
  );
  assert.match(
    threeSectionSrc,
    /<LiveRoomManagerSection[\s\S]*?initialRoomId=\{initialRoomId\}[\s\S]*?onRoomChange=\{onRoomChange\}/,
    'ThreeSectionPlatform must forward initialRoomId and onRoomChange to LiveRoomManagerSection'
  );
});

test('RT-2: LiveRoomManagerSection.tsx initializes, syncs, and publishes room state across tab switches', () => {
  const roomMgrSrc = readSource('src/components/LiveRoomManagerSection.tsx');

  // Props include initialRoomId and onRoomChange
  assert.match(roomMgrSrc, /initialRoomId\?:\s*string;/, 'LiveRoomManagerSection must accept initialRoomId prop');
  assert.match(
    roomMgrSrc,
    /onRoomChange\?:\s*\(\s*roomId:\s*string\s*\)\s*=>\s*void;/,
    'LiveRoomManagerSection must accept onRoomChange prop'
  );

  // Initializes roomIdInput and activeRoomId from initialRoomId || ''
  assert.match(
    roomMgrSrc,
    /const\s+\[\s*roomIdInput\s*,\s*setRoomIdInput\s*\]\s*=\s*useState\(\s*initialRoomId\s*\|\|\s*['"]['"]\s*\)/,
    "roomIdInput must initialize from initialRoomId || ''"
  );
  assert.match(
    roomMgrSrc,
    /const\s+\[\s*activeRoomId\s*,\s*setActiveRoomId\s*\]\s*=\s*useState\(\s*initialRoomId\s*\|\|\s*['"]['"]\s*\)/,
    "activeRoomId must initialize from initialRoomId || ''"
  );

  // Syncs initialRoomId via useEffect
  assert.match(
    roomMgrSrc,
    /useEffect\(\(\)\s*=>\s*\{\s*if\s*\(\s*initialRoomId\s*&&\s*initialRoomId\s*!==\s*activeRoomId\s*\)\s*\{[\s\S]*?setRoomIdInput\(\s*initialRoomId\s*\);[\s\S]*?setActiveRoomId\(\s*initialRoomId\s*\);[\s\S]*?\}\s*[\s\S]*?\},\s*\[\s*initialRoomId\s*\]\s*\)/,
    'LiveRoomManagerSection must sync initialRoomId to roomIdInput and activeRoomId via useEffect'
  );

  // Publishes activeRoomId via onRoomChange?.(activeRoomId)
  assert.match(
    roomMgrSrc,
    /useEffect\(\(\)\s*=>\s*\{\s*if\s*\(\s*activeRoomId\s*\)\s*onRoomChange\?\.\(\s*activeRoomId\s*\);[\s\S]*?\},\s*\[\s*activeRoomId\s*\]\s*\)/,
    'LiveRoomManagerSection must publish activeRoomId via onRoomChange?.(activeRoomId)'
  );
});
