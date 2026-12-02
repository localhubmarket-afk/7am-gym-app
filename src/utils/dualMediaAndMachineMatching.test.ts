import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CURATED_MACHINE_CATALOG,
  buildConfirmedMachineMediaProfile,
  buildPendingProposalFromVisionResponse,
  getCandidateMachinesForExercise,
  normalizeFavoriteVideoUrl,
  resolveCanonicalMediaKey,
  resolveStrictDualMediaHierarchy,
  verifyDualMediaWcagAndEli12
} from './dualMediaAndMachineMatching';

test('Layer 1 silent loop enforces strict audio protection and Layer 2 stays collapsed by default', () => {
  const result = resolveStrictDualMediaHierarchy({
    exercise: {
      id: 'mon_bench',
      name: 'Barbell Bench Press',
      equipType: 'barbell',
      videoUrl: 'https://www.youtube.com/watch?v=rT7DgCr-3pg'
    },
    customVideosByEx: {},
    machineMediaByEx: {},
    isVideoTutorialExpanded: false
  });

  assert.equal(result.layer1SilentLoop.isStrictlySilent, true);
  assert.equal(result.layer1SilentLoop.audioFocusSafe, true);
  assert.equal(result.layer1SilentLoop.usesAudioElement, false);
  assert.equal(result.layer1SilentLoop.usesAutoplayVideo, false);
  assert.equal(result.layer1SilentLoop.gifUrl, '/assets/demos/push-press-loop.gif');
  assert.match(result.layer1SilentLoop.unboxedKickerText, /Barbell · Press Loop · Silent/);

  assert.equal(result.layer2VideoTutorial.defaultExpanded, false);
  assert.equal(result.layer2VideoTutorial.isExpanded, false);
  assert.equal(result.layer2VideoTutorial.mountsAudioOrIframeByDefault, false);
  assert.equal(result.layer2VideoTutorial.sourcePriority, 'default_verified');
  assert.ok(result.layer2VideoTutorial.embedUrl);
  assert.equal(result.layer2VideoTutorial.embedUrl!.includes('autoplay=1'), false);
  assert.equal(
    result.layer2VideoTutorial.embedUrl,
    'https://www.youtube-nocookie.com/embed/rT7DgCr-3pg?rel=0&modestbranding=1'
  );
});

test('Layer 1 respects prefers-reduced-motion and manual pause toggle', () => {
  const reduced = resolveStrictDualMediaHierarchy({
    exercise: { id: 'mon_bench', name: 'Barbell Bench Press', equipType: 'barbell' },
    prefersReducedMotion: true
  });
  assert.equal(reduced.layer1SilentLoop.isPaused, true);
  assert.equal(reduced.layer1SilentLoop.pauseToggleLabel, 'Play Loop');

  const pausedManually = resolveStrictDualMediaHierarchy({
    exercise: { id: 'mon_bench', name: 'Barbell Bench Press', equipType: 'barbell' },
    isLoopPaused: true
  });
  assert.equal(pausedManually.layer1SilentLoop.isPaused, true);
  assert.equal(pausedManually.layer1SilentLoop.pauseToggleLabel, 'Play Loop');
});

test('Global Favorite Video Override resolves identically across weeks and multi-frequency slots', () => {
  const tueCalfKey = resolveCanonicalMediaKey({ id: 'tue_calf', name: 'Standing Calf Raises' });
  const satCalfKey = resolveCanonicalMediaKey({ id: 'sat_calf', name: 'Standing Calf Raises' });
  const benchKey = resolveCanonicalMediaKey({ id: 'mon_bench', name: 'Barbell Bench Press' });
  assert.equal(tueCalfKey, 'family_calf_raise');
  assert.equal(satCalfKey, 'family_calf_raise');
  assert.equal(benchKey, 'mon_bench');
  assert.equal(tueCalfKey, satCalfKey);

  const customVideosByEx: Record<string, string> = {
    [tueCalfKey]: 'https://youtu.be/-M4-G8p8fmc'
  };

  const week1Tuesday = resolveStrictDualMediaHierarchy({
    exercise: { id: 'tue_calf', name: 'Standing Calf Raises', equipType: 'machine' },
    customVideosByEx,
    defaultVideoUrl: 'https://www.youtube.com/watch?v=default1234'
  });
  const week2Saturday = resolveStrictDualMediaHierarchy({
    exercise: { id: 'sat_calf', name: 'Standing Calf Raises', equipType: 'machine' },
    customVideosByEx,
    defaultVideoUrl: 'https://www.youtube.com/watch?v=default1234'
  });

  assert.equal(week1Tuesday.layer2VideoTutorial.sourcePriority, 'favorite_override');
  assert.equal(week2Saturday.layer2VideoTutorial.sourcePriority, 'favorite_override');
  assert.equal(week1Tuesday.layer2VideoTutorial.embedUrl, week2Saturday.layer2VideoTutorial.embedUrl);
  assert.equal(
    week2Saturday.layer2VideoTutorial.embedUrl,
    'https://www.youtube-nocookie.com/embed/-M4-G8p8fmc?rel=0&modestbranding=1'
  );
  assert.match(week2Saturday.layer2VideoTutorial.sourceBadgeText, /Active All Weeks/);
});

test('Confirmed Machine Photo Match updates BOTH Layer 1 loop/modality and Layer 2 tutorial', () => {
  const canonicalKey = resolveCanonicalMediaKey({ id: 'mon_bench', name: 'Barbell Bench Press' });
  const confirmed = buildConfirmedMachineMediaProfile({
    canonicalExId: canonicalKey,
    catalogKey: 'seated_chest_press_pin',
    photoDataUrl: 'data:image/jpeg;base64,abc123',
    confidenceLabel: 'High Match'
  });

  const mediaWithMachine = resolveStrictDualMediaHierarchy({
    exercise: { id: 'mon_bench', name: 'Barbell Bench Press', equipType: 'barbell' },
    customVideosByEx: {},
    machineMediaByEx: { [canonicalKey]: confirmed },
    defaultVideoUrl: 'https://www.youtube.com/watch?v=rT7DgCr-3pg'
  });

  assert.equal(mediaWithMachine.layer1SilentLoop.isMachineMatched, true);
  assert.equal(mediaWithMachine.layer1SilentLoop.equipmentModality, 'machine');
  assert.equal(mediaWithMachine.layer1SilentLoop.gifUrl, '/assets/demos/push-press-loop.gif');
  assert.match(mediaWithMachine.layer1SilentLoop.unboxedKickerText, /Seated Chest Press Machine/);
  assert.equal(mediaWithMachine.layer2VideoTutorial.sourcePriority, 'machine_match');
  assert.equal(
    mediaWithMachine.layer2VideoTutorial.embedUrl,
    'https://www.youtube-nocookie.com/embed/xUm0BiZCWlQ?rel=0&modestbranding=1'
  );
  assert.match(mediaWithMachine.layer2VideoTutorial.toggleButtonLabel, /Seated Chest Press Machine/);

  // Priority 1 check: Global Favorite Video still overrides Layer 2 while Layer 1 keeps confirmed machine loop!
  const mediaWithBoth = resolveStrictDualMediaHierarchy({
    exercise: { id: 'mon_bench', name: 'Barbell Bench Press', equipType: 'barbell' },
    customVideosByEx: { [canonicalKey]: 'https://youtube.com/shorts/dQw4w9WgXcQ' },
    machineMediaByEx: { [canonicalKey]: confirmed },
    defaultVideoUrl: 'https://www.youtube.com/watch?v=rT7DgCr-3pg'
  });
  assert.equal(mediaWithBoth.layer1SilentLoop.isMachineMatched, true);
  assert.equal(mediaWithBoth.layer2VideoTutorial.sourcePriority, 'favorite_override');
  assert.equal(
    mediaWithBoth.layer2VideoTutorial.embedUrl,
    'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?rel=0&modestbranding=1'
  );
});

test('normalizeFavoriteVideoUrl validates YouTube, Shorts, Vimeo, direct MP4, and rejects unsafe or invalid links', () => {
  const ytWatch = normalizeFavoriteVideoUrl('https://www.youtube.com/watch?v=rT7DgCr-3pg');
  assert.equal(ytWatch.isValid, true);
  assert.equal(ytWatch.provider, 'youtube');
  assert.equal(ytWatch.embedUrl?.includes('autoplay=1'), false);

  const ytShort = normalizeFavoriteVideoUrl('https://youtu.be/xUm0BiZCWlQ?t=12');
  assert.equal(ytShort.isValid, true);
  assert.equal(ytShort.videoId, 'xUm0BiZCWlQ');

  const vimeo = normalizeFavoriteVideoUrl('https://vimeo.com/123456789');
  assert.equal(vimeo.isValid, true);
  assert.equal(vimeo.provider, 'vimeo');
  assert.equal(vimeo.embedUrl, 'https://player.vimeo.com/video/123456789?dnt=1');

  const mp4 = normalizeFavoriteVideoUrl('https://cdn.example.com/demo/press.mp4');
  assert.equal(mp4.isValid, true);
  assert.equal(mp4.isDirectVideo, true);

  const xss = normalizeFavoriteVideoUrl('javascript:alert(1)');
  assert.equal(xss.isValid, false);

  const bad = normalizeFavoriteVideoUrl('not-a-link');
  assert.equal(bad.isValid, false);
});

test('getCandidateMachinesForExercise and buildPendingProposalFromVisionResponse pick relevant gym machines', () => {
  const benchCandidates = getCandidateMachinesForExercise({
    id: 'mon_bench',
    name: 'Barbell Bench Press',
    equipType: 'barbell'
  });
  assert.ok(benchCandidates.length >= 4);
  assert.equal(benchCandidates[0].category, 'chest_press');

  const proposal = buildPendingProposalFromVisionResponse({
    canonicalExId: 'barbell_bench_press',
    exId: 'mon_bench',
    exerciseName: 'Barbell Bench Press',
    photoDataUrl: 'data:image/png;base64,xyz',
    visionPayload: {
      matchedCatalogKey: 'pec_deck_fly_machine',
      machineName: 'Pec Deck / Machine Chest Fly',
      equipmentModality: 'machine',
      movementLoopKey: 'isolation_core',
      loadMode: 'pin_stack',
      confidenceLabel: 'High Match',
      setupCue: 'Keep elbows slightly bent and squeeze your chest in front.'
    }
  });
  assert.equal(proposal.status, 'ready');
  assert.equal(proposal.detectedCatalogKey, 'pec_deck_fly_machine');
  assert.equal(proposal.loopGifUrl, '/assets/demos/isolation-core-loop.gif');
  assert.equal(proposal.tutorialVideoUrl, 'https://www.youtube.com/watch?v=Z57CtFmRMxA');
});

test('WCAG 2.2 AA contrast (>= 4.5:1) and ELI12 cues pass across all curated machine profiles', () => {
  assert.ok(CURATED_MACHINE_CATALOG.length >= 16);
  const audit = verifyDualMediaWcagAndEli12();
  assert.equal(audit.allContrastPass, true, `Min contrast was ${audit.minContrast}:1`);
  assert.equal(audit.allCatalogCuesEli12, true);
});
