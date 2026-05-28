/* ============================================================
   로봇 개가 움직여요 - app.js
   초등학교 3학년 영어 수업 인터랙티브 학습 페이지
   ============================================================ */

'use strict';

/* ──────────────────────────────────────────────────────────
   STATE
────────────────────────────────────────────────────────── */
const state = {
  currentPose: 'stand',    // 'stand' | 'sit' | 'jump'
  isDoorOpen: false,
  logEntries: [],
  score: 0,
  masteredWords: new Set(),
  audioCache: {},           // word → AudioBuffer or null
  audioContext: null,
  speechSynthAvailable: typeof window !== 'undefined' && 'speechSynthesis' in window,
};

/* ──────────────────────────────────────────────────────────
   CONSTANTS
────────────────────────────────────────────────────────── */
const VALID_WORDS = ['sit', 'stand', 'jump', 'open', 'close'];

const WORD_ICONS = {
  sit:   '🐾',
  stand: '🤖',
  jump:  '⭐',
  open:  '🚪',
  close: '🔒',
};

const WORD_MEANINGS = {
  sit:   '앉아요 🐾',
  stand: '일어서요 🤖',
  jump:  '점프해요 ⭐',
  open:  '문이 열려요 🚪',
  close: '문이 닫혀요 🔒',
};

/* ──────────────────────────────────────────────────────────
   DOM REFERENCES
────────────────────────────────────────────────────────── */
const $ = id => document.getElementById(id);

const els = {
  input:        () => $('commandInput'),
  actionBtn:    () => $('actionButton'),
  robotWrapper: () => $('robotDogWrapper'),
  doorPanel:    () => $('doorPanel'),
  bubbleText:   () => $('bubbleText'),
  speechBubble: () => $('speechBubble'),
  feedback:     () => $('feedbackArea'),
  logGrid:      () => $('logGrid'),
  logEmpty:     () => $('logEmpty'),
  logCount:     () => $('logCountBadge'),
  scoreDisplay: () => $('scoreDisplay'),
  progressBar:  () => $('progressBar'),
  masteredWords:() => $('masteredWords'),
};

/* ──────────────────────────────────────────────────────────
   TTS — Web Speech API (Pre-loading + Caching)
   남성 목소리 우선 선택, 즉시 재생 최적화
────────────────────────────────────────────────────────── */
let ttsVoice = null;
let voicesLoaded = false;

/**
 * 사용 가능한 남성 목소리 중 최선을 선택합니다.
 */
function selectMaleVoice() {
  if (!state.speechSynthAvailable) return null;

  const voices = speechSynthesis.getVoices();
  if (!voices.length) return null;

  // 영어 남성 목소리 키워드
  const maleKeywords = ['male', 'man', 'guy', 'david', 'mark', 'james', 'daniel',
    'alex', 'fred', 'george', 'tom', 'paul', 'richard', 'eric', 'mike'];

  // 1순위: 영어 + 남성 키워드
  let voice = voices.find(v =>
    v.lang.startsWith('en') &&
    maleKeywords.some(k => v.name.toLowerCase().includes(k))
  );

  // 2순위: 영어 목소리 (Google US English 등)
  if (!voice) {
    voice = voices.find(v => v.lang === 'en-US');
  }

  // 3순위: 아무 영어 목소리
  if (!voice) {
    voice = voices.find(v => v.lang.startsWith('en'));
  }

  // 4순위: 첫 번째 목소리
  if (!voice) {
    voice = voices[0];
  }

  return voice;
}

/**
 * 페이지 로드 시 TTS 워밍업 (딜레이 최소화)
 * — 빈 utterance를 한 번 실행해서 TTS 엔진을 깨우고
 *   5개 단어를 미리 발화 큐에 등록합니다.
 */
function prewarmTTS() {
  if (!state.speechSynthAvailable) return;

  function doPrewarm() {
    ttsVoice = selectMaleVoice();

    // 엔진 웜업: 빈 발화
    const warmup = new SpeechSynthesisUtterance(' ');
    warmup.volume = 0;
    warmup.rate   = 1;
    speechSynthesis.speak(warmup);

    // 각 단어를 한 번씩 volume=0으로 발화 → 캐싱 효과
    VALID_WORDS.forEach((word, i) => {
      const utt = new SpeechSynthesisUtterance(word);
      utt.lang   = 'en-US';
      utt.volume = 0;
      utt.rate   = 0.95;
      utt.pitch  = 0.85;
      if (ttsVoice) utt.voice = ttsVoice;
      utt.onend = () => {
        state.audioCache[word] = true; // 캐시됨 표시
        if (i === VALID_WORDS.length - 1) {
          hideTTSLoading();
        }
      };
      speechSynthesis.speak(utt);
    });
  }

  // 목소리 목록이 비동기 로드될 수 있으므로 처리
  if (speechSynthesis.getVoices().length > 0) {
    doPrewarm();
  } else {
    speechSynthesis.onvoiceschanged = () => {
      if (!voicesLoaded) {
        voicesLoaded = true;
        doPrewarm();
      }
    };
    // 2초 후에도 안 되면 강제 실행
    setTimeout(() => {
      if (!voicesLoaded) {
        voicesLoaded = true;
        doPrewarm();
      }
    }, 2000);
  }
}

/**
 * 단어를 즉시 남성 목소리로 읽어줍니다.
 */
function speakWord(word) {
  if (!state.speechSynthAvailable) return;

  // 현재 재생 중인 것 취소
  speechSynthesis.cancel();

  // 목소리 재확인
  if (!ttsVoice) {
    ttsVoice = selectMaleVoice();
  }

  const utt = new SpeechSynthesisUtterance(word);
  utt.lang  = 'en-US';
  utt.rate  = 0.92;     // 약간 천천히 — 학생 청취 최적화
  utt.pitch = 0.80;     // 낮은 피치 = 남성스러운 목소리
  utt.volume = 1.0;
  if (ttsVoice) utt.voice = ttsVoice;

  speechSynthesis.speak(utt);
}

function showTTSLoading() {
  let el = document.getElementById('ttsLoadingBadge');
  if (!el) {
    el = document.createElement('div');
    el.id = 'ttsLoadingBadge';
    el.className = 'tts-loading';
    el.innerHTML = '⚙️ 음성 준비 중...';
    document.body.appendChild(el);
  }
  el.classList.remove('hidden');
}

function hideTTSLoading() {
  const el = document.getElementById('ttsLoadingBadge');
  if (el) {
    el.innerHTML = '✅ 음성 준비 완료!';
    setTimeout(() => el.classList.add('hidden'), 1800);
  }
}

/* ──────────────────────────────────────────────────────────
   ANIMATIONS — Robot Dog
────────────────────────────────────────────────────────── */

/**
 * 말풍선 텍스트를 업데이트합니다.
 */
function setBubble(text, isError = false) {
  const bubble = els.speechBubble();
  const textEl = els.bubbleText();

  bubble.classList.remove('shake');

  if (isError) {
    textEl.textContent = 'try again!';
    void bubble.offsetWidth; // reflow
    bubble.classList.add('shake');
  } else {
    textEl.textContent = text;
  }
}

/**
 * sit 동작
 */
function doSit() {
  const wrapper = els.robotWrapper();
  wrapper.classList.remove('jumping', 'standing');
  wrapper.classList.add('sitting');
  setBubble('sit!');
  state.currentPose = 'sit';
}

/**
 * stand 동작
 */
function doStand() {
  const wrapper = els.robotWrapper();
  wrapper.classList.remove('jumping', 'sitting');
  setBubble('stand!');
  state.currentPose = 'stand';
}

/**
 * jump 동작
 */
function doJump() {
  const wrapper = els.robotWrapper();
  wrapper.classList.remove('sitting');
  wrapper.classList.remove('jumping');
  void wrapper.offsetWidth; // reflow
  wrapper.classList.add('jumping');

  setBubble('jump!');
  state.currentPose = 'jump';

  // 점프 끝나면 원래 상태로 복귀
  wrapper.addEventListener('animationend', () => {
    wrapper.classList.remove('jumping');
    state.currentPose = 'stand';
  }, { once: true });
}

/**
 * open 동작 (문 열기)
 */
function doOpen() {
  const door = els.doorPanel();
  door.classList.add('door-open');
  setBubble('open!');
  state.isDoorOpen = true;
}

/**
 * close 동작 (문 닫기)
 */
function doClose() {
  const door = els.doorPanel();
  door.classList.remove('door-open');
  setBubble('close!');
  state.isDoorOpen = false;
}

/**
 * 입력줄 위 단어 뜻 표시/숨김
 */
function showMeaning(word, meaning) {
  const display  = $('meaningDisplay');
  const wordEl   = $('meaningWord');
  const textEl   = $('meaningText');

  wordEl.textContent = word;
  textEl.textContent = meaning;
  display.classList.remove('error-flash');
  void display.offsetWidth; // reflow
  display.classList.add('visible');
}

function hideMeaning() {
  const display = $('meaningDisplay');
  display.classList.remove('visible');
}

/**
 * 오답 처리
 */
function doError(input) {
  // 입력창 흔들기
  const inputEl = els.input();
  inputEl.classList.remove('shake-input');
  void inputEl.offsetWidth;
  inputEl.classList.add('shake-input');
  inputEl.addEventListener('animationend', () => {
    inputEl.classList.remove('shake-input');
  }, { once: true });

  // 말풍선 에러
  setBubble('', true);

  // 피드백 메시지
  showFeedback(`"${input}"은(는) 알 수 없는 명령어예요. sit / stand / jump / open / close 를 입력해 보세요!`, 'error');
}

/* ──────────────────────────────────────────────────────────
   FEEDBACK
────────────────────────────────────────────────────────── */
let feedbackTimer = null;

function showFeedback(msg, type = 'success') {
  const el = els.feedback();
  el.textContent = msg;
  el.className = `feedback-area ${type}`;

  clearTimeout(feedbackTimer);
  feedbackTimer = setTimeout(() => {
    el.textContent = '';
    el.className = 'feedback-area';
  }, 3000);
}

/* ──────────────────────────────────────────────────────────
   SCORE & PROGRESS
────────────────────────────────────────────────────────── */
function updateScore(word) {
  state.score += 10;
  els.scoreDisplay().textContent = `${state.score}점`;

  // 진행도 (5단어 * 최대 10회 기준, 최대 100%)
  const pct = Math.min(100, state.score);
  els.progressBar().style.width = `${pct}%`;

  // 마스터드 단어 배지
  if (!state.masteredWords.has(word)) {
    state.masteredWords.add(word);
    const container = els.masteredWords();
    const placeholder = container.querySelector('.mastered-placeholder');
    if (placeholder) placeholder.remove();

    const badge = document.createElement('span');
    badge.className = 'mastered-badge';
    badge.textContent = `✓ ${word}`;
    container.appendChild(badge);
  }
}

/* ──────────────────────────────────────────────────────────
   LEARNING LOG
────────────────────────────────────────────────────────── */
function addLogEntry(word) {
  const now = new Date();
  const timeStr = now.toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit', second: '2-digit' });

  const entry = { word, time: timeStr, id: Date.now() };
  state.logEntries.unshift(entry);

  // 빈 상태 숨기기
  els.logEmpty().style.display = 'none';

  // 카드 생성
  const card = createLogCard(entry);
  const grid = els.logGrid();
  grid.insertBefore(card, grid.firstChild);

  // 카운트 업데이트
  els.logCount().textContent = `${state.logEntries.length}개`;
}

function createLogCard(entry) {
  const { word, time } = entry;

  const card = document.createElement('div');
  card.className = 'log-card';
  card.setAttribute('role', 'button');
  card.setAttribute('tabindex', '0');
  card.setAttribute('aria-label', `${word} 다시 듣기`);

  card.innerHTML = `
    <span class="log-card-icon">${WORD_ICONS[word] || '🎯'}</span>
    <span class="log-card-word">${word}</span>
    <div class="log-card-meta">
      <span class="log-card-meaning">${WORD_MEANINGS[word] || ''}</span>
    </div>
    <span class="log-card-time">${time}</span>
    <div class="log-card-replay">🔊 다시 듣기</div>
  `;

  // 클릭 / 키보드 접근성
  const playReplay = () => speakWord(word);
  card.addEventListener('click', playReplay);
  card.addEventListener('keydown', e => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      playReplay();
    }
  });

  return card;
}

function clearLog() {
  if (!state.logEntries.length) return;
  if (!confirm('학습 로그를 초기화할까요?')) return;

  state.logEntries = [];
  els.logGrid().innerHTML = '';
  els.logEmpty().style.display = '';
  els.logCount().textContent = '0개';
}

/* ──────────────────────────────────────────────────────────
   MAIN COMMAND HANDLER
────────────────────────────────────────────────────────── */
function handleCommand() {
  const inputEl = els.input();
  const raw     = inputEl.value.trim();
  // 문장 부호(마침표, 물음표, 느낌표 등) 제거 후 소문자 변환
  const word    = raw.toLowerCase().replace(/[.,\/#!$%\^&\*;:{}=\-_`~()?]/g, "");

  if (!word) {
    inputEl.focus();
    return;
  }

  // 버튼 클릭 효과
  const btn = els.actionBtn();
  btn.classList.add('clicked');
  btn.addEventListener('animationend', () => btn.classList.remove('clicked'), { once: true });

  if (VALID_WORDS.includes(word)) {
    // ── 정답 처리 ──
    speakWord(word);   // TTS 즉시 재생
    executeAction(word);
    updateScore(word);
    addLogEntry(word);
    showMeaning(word, WORD_MEANINGS[word]);   // 입력선 위 단어 뜻 표시
    showFeedback(`${WORD_ICONS[word]} "${word}" — ${WORD_MEANINGS[word]}`, 'success');
    inputEl.value = '';
  } else {
    // ── 오답 처리 ──
    hideMeaning();
    doError(raw);
  }

  inputEl.focus();
}

/**
 * 단어에 따른 동작 실행
 */
function executeAction(word) {
  switch (word) {
    case 'sit':   doSit();   break;
    case 'stand': doStand(); break;
    case 'jump':  doJump();  break;
    case 'open':  doOpen();  break;
    case 'close': doClose(); break;
  }
}

/**
 * 태그/도움말 클릭 시 자동 입력 + 실행
 */
function tryWord(word) {
  const inputEl = els.input();
  inputEl.value = word;
  inputEl.focus();
  handleCommand();
}

/* ──────────────────────────────────────────────────────────
   INPUT EVENT LISTENERS  (태블릿 호환 완전판)
────────────────────────────────────────────────────────── */
function initInputListeners() {
  const inputEl = els.input();

  // IME 조합 상태 추적 (한글/중국어 등 소프트키보드 및 필기 입력 시 필요)
  let isComposing = false;
  inputEl.addEventListener('compositionstart', () => { isComposing = true; });
  inputEl.addEventListener('compositionend',   () => {
    isComposing = false;
    // 조합 완료 후 소문자 동기화
    inputEl.value = inputEl.value.toLowerCase();

    // 필기 입력 조합 완료 후 자동 인식 실행
    const cleaned = inputEl.value.trim().toLowerCase().replace(/[.,\/#!$%\^&\*;:{}=\-_`~()?]/g, "");
    if (VALID_WORDS.includes(cleaned)) {
      handleCommand();
    }
  });

  // ① keydown — PC 키보드 및 일부 태블릿 하드웨어 키보드
  inputEl.addEventListener('keydown', e => {
    if (e.key === 'Enter' && !isComposing && !e.isComposing) {
      e.preventDefault();
      handleCommand();
    }
  });

  // ② keyup — 태블릿 소프트키보드는 keydown 대신 keyup에서 Enter 발생하는 경우 있음
  inputEl.addEventListener('keyup', e => {
    if (e.key === 'Enter' && !isComposing && !e.isComposing) {
      e.preventDefault();
      handleCommand();
    }
  });

  // ③ 소문자 변환 & 스마트펜 실시간 인식 — 태블릿 자동 대문자(autocapitalize) 및 스마트펜 입력 호환
  inputEl.addEventListener('input', e => {
    const rawVal = e.target.value;
    const cleaned = rawVal.trim().toLowerCase().replace(/[.,\/#!$%\^&\*;:{}=\-_`~()?]/g, "");

    // 소문자 변환 (IME 조합 중이 아닐 때만 안전하게 실행)
    if (!isComposing && !e.target.isComposing) {
      const pos = e.target.selectionStart;
      const lower = rawVal.toLowerCase();
      if (rawVal !== lower) {
        e.target.value = lower;
        try { e.target.setSelectionRange(pos, pos); } catch (_) {}
      }
    }

    // 스마트펜 필기 인식 또는 타이핑 중 단어가 정확히 일치하면 자동 실행
    if (VALID_WORDS.includes(cleaned)) {
      handleCommand();
    }
  });

  // ④ 동작하기 버튼 — 터치 300ms 딜레이 제거 (touchend 즉시 실행)
  const btn = els.actionBtn();
  btn.addEventListener('touchend', e => {
    e.preventDefault();   // 이어지는 click 이벤트 중복 방지
    handleCommand();
  }, { passive: false });
}


/* ──────────────────────────────────────────────────────────
   IDLE ANIMATION — 로봇 개가 가끔 반응
────────────────────────────────────────────────────────── */
function initIdleAnimation() {
  let idleTimer;

  function schedulePoke() {
    idleTimer = setTimeout(() => {
      if (state.currentPose === 'stand') {
        const bubble = els.speechBubble();
        const phrases = ['👀 명령해 줘!', '🎵 준비됐어요!', '⭐ 해 봐요!', '🤖 명령하기!'];
        els.bubbleText().textContent = phrases[Math.floor(Math.random() * phrases.length)];
      }
      schedulePoke();
    }, 8000 + Math.random() * 6000);
  }

  schedulePoke();
}

/* ──────────────────────────────────────────────────────────
   INIT
────────────────────────────────────────────────────────── */
function init() {
  // TTS 워밍업 표시
  showTTSLoading();

  // 이벤트 리스너 초기화
  initInputListeners();

  // TTS 프리워밍 (백그라운드)
  prewarmTTS();

  // 아이들 애니메이션
  initIdleAnimation();

  // 초기 포커스
  setTimeout(() => {
    els.input().focus();
  }, 500);

  console.log('🤖 로봇 개가 움직여요 - 초기화 완료!');
}

// DOM 준비되면 실행
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init);
} else {
  init();
}

// 전역 노출 (HTML onclick 속성에서 사용)
window.handleCommand = handleCommand;
window.tryWord       = tryWord;
window.clearLog      = clearLog;
