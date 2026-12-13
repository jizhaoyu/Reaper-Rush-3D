import './archive.css';
import { WORLD_META } from '../core/constants';
import { RUN_ACHIEVEMENTS, sanitizeRunArchive } from '../core/runArchive';
import type { SaveData } from '../core/types';

const numberFormat = new Intl.NumberFormat('zh-CN');
const timeFormat = new Intl.DateTimeFormat('zh-CN', {
  month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false,
});

function textElement<K extends keyof HTMLElementTagNameMap>(
  tag: K, className: string, text: string
): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  element.className = className;
  element.textContent = text;
  return element;
}

/** Read-only view over the save: opening the archive never grants or changes rewards. */
export class ArchiveController {
  private readonly root: HTMLDivElement;
  private readonly closeButton: HTMLButtonElement;
  private readonly stats: HTMLDListElement;
  private readonly achievements: HTMLDivElement;
  private readonly history: HTMLUListElement;
  private readonly achievementCount: HTMLSpanElement;
  private readonly historyCount: HTMLSpanElement;
  private readonly scrollArea: HTMLDivElement;
  private returnFocus: HTMLElement | null = null;

  constructor(container: HTMLElement, private readonly getSave: () => SaveData) {
    this.root = document.createElement('div');
    this.root.id = 'screen-archive';
    this.root.className = 'archive-overlay overlay-modal hidden';
    this.root.setAttribute('role', 'dialog');
    this.root.setAttribute('aria-modal', 'true');
    this.root.setAttribute('aria-labelledby', 'archive-title');
    this.root.setAttribute('aria-describedby', 'archive-description');
    this.root.innerHTML = `
      <div class="archive-panel">
        <header class="archive-header">
          <div class="archive-heading">
            <span class="archive-emblem" aria-hidden="true">🏆</span>
            <div>
              <h2 id="archive-title">逃亡档案</h2>
              <p id="archive-description">每一次逃离，都留下你的纪录。</p>
            </div>
          </div>
          <button type="button" class="archive-close" id="btn-archive-close">返回 <span>Esc</span></button>
        </header>
        <div class="archive-scroll" tabindex="0" role="region" aria-label="档案内容，可滚动">
          <dl class="archive-stats" aria-label="累计成绩"></dl>
          <div class="archive-columns">
            <section class="archive-achievements-section" aria-labelledby="archive-achievements-title">
              <div class="archive-section-heading">
                <h3 id="archive-achievements-title">逃亡成就</h3>
                <span class="archive-achievement-count"></span>
              </div>
              <p class="archive-section-note">达成即自动发放骷髅币，每项奖励只领取一次。</p>
              <div class="archive-achievements"></div>
            </section>
            <section class="archive-history-section" aria-labelledby="archive-history-title">
              <div class="archive-section-heading">
                <h3 id="archive-history-title">最近战绩</h3>
                <span class="archive-history-count"></span>
              </div>
              <p class="archive-section-note">保留最近 8 局，收益为含成就奖励的实际入账。</p>
              <ul class="archive-history"></ul>
            </section>
          </div>
          <p class="archive-footnote">档案从本次更新后的正式跑局开始累计；操作训练不计入成绩。</p>
        </div>
      </div>
    `;
    this.closeButton = this.root.querySelector<HTMLButtonElement>('#btn-archive-close')!;
    this.stats = this.root.querySelector<HTMLDListElement>('.archive-stats')!;
    this.achievements = this.root.querySelector<HTMLDivElement>('.archive-achievements')!;
    this.history = this.root.querySelector<HTMLUListElement>('.archive-history')!;
    this.achievementCount = this.root.querySelector<HTMLSpanElement>('.archive-achievement-count')!;
    this.historyCount = this.root.querySelector<HTMLSpanElement>('.archive-history-count')!;
    this.scrollArea = this.root.querySelector<HTMLDivElement>('.archive-scroll')!;
    this.closeButton.addEventListener('click', () => this.close());
    this.root.addEventListener('click', (event) => {
      if (event.target === this.root) this.close();
    });
    container.appendChild(this.root);
  }

  get isOpen(): boolean {
    return !this.root.classList.contains('hidden');
  }

  open(returnFocus: HTMLElement | null = document.activeElement as HTMLElement | null): void {
    if (this.isOpen) return;
    this.returnFocus = returnFocus;
    this.refresh();
    this.root.classList.remove('hidden');
    this.scrollArea.scrollTop = 0;
    this.closeButton.focus({ preventScroll: true });
  }

  close(restoreFocus = true): void {
    if (!this.isOpen) return;
    this.root.classList.add('hidden');
    if (restoreFocus && this.returnFocus?.isConnected) {
      this.returnFocus.focus({ preventScroll: true });
    }
    this.returnFocus = null;
  }

  /** The menu forwards keys here before its run/retry shortcuts can fire. */
  handleKeyDown(event: KeyboardEvent): void {
    if (!this.isOpen) return;
    event.stopPropagation();
    event.stopImmediatePropagation();
    if (event.code === 'Escape') {
      event.preventDefault();
      this.close();
    } else if (event.code === 'Tab') {
      const focusable = Array.from(this.root.querySelectorAll<HTMLElement>(
        'button:not(:disabled), [tabindex="0"]'
      ));
      const current = focusable.indexOf(document.activeElement as HTMLElement);
      // Also recover focus if a background control acquired it between key presses.
      if (current < 0 || (event.shiftKey && current === 0) || (!event.shiftKey && current === focusable.length - 1)) {
        event.preventDefault();
        (event.shiftKey ? focusable.at(-1) : focusable[0])?.focus();
      }
    }
  }

  refresh(): void {
    const archive = sanitizeRunArchive(this.getSave().runArchive);
    const statistics = [
      ['正式跑局', numberFormat.format(archive.totalRuns), '局'],
      ['累计奔跑', numberFormat.format(archive.totalDistance), 'm'],
      ['冒险通关', numberFormat.format(archive.totalClears), '次'],
      ['最高连击', numberFormat.format(archive.bestCombo), '连击'],
    ];
    this.stats.replaceChildren(...statistics.map(([label, value, unit]) => {
      const item = document.createElement('div');
      item.className = 'archive-stat';
      const term = textElement('dt', 'archive-stat-label', label);
      const definition = document.createElement('dd');
      definition.append(textElement('strong', 'archive-stat-value', value), textElement('span', 'archive-stat-unit', unit));
      item.append(term, definition);
      return item;
    }));

    const unlocked = new Set(archive.unlockedAchievements);
    this.achievementCount.textContent = `${unlocked.size} / ${RUN_ACHIEVEMENTS.length} 已达成`;
    this.achievements.replaceChildren(...RUN_ACHIEVEMENTS.map((achievement) => {
      const complete = unlocked.has(achievement.id);
      const value = complete ? achievement.target : Math.min(achievement.target, archive[achievement.metric]);
      const item = document.createElement('article');
      item.className = `archive-achievement${complete ? ' archive-achievement-complete' : ''}`;
      const heading = document.createElement('div');
      heading.className = 'archive-achievement-heading';
      const icon = textElement('span', 'archive-achievement-icon', achievement.icon);
      icon.setAttribute('aria-hidden', 'true');
      const title = textElement('h4', 'archive-achievement-title', achievement.title);
      title.id = `archive-achievement-${achievement.id}`;
      heading.append(icon, title);
      const reward = textElement('span', 'archive-achievement-reward', `+${achievement.reward} 💀`);
      const description = textElement('p', 'archive-achievement-description', achievement.description);
      const progress = document.createElement('progress');
      progress.className = 'archive-progress';
      progress.max = achievement.target;
      progress.value = value;
      progress.setAttribute('aria-labelledby', title.id);
      const progressRow = document.createElement('div');
      progressRow.className = 'archive-progress-row';
      progressRow.append(
        textElement('span', 'archive-progress-label', `${numberFormat.format(value)} / ${numberFormat.format(achievement.target)}`),
        textElement('span', 'archive-achievement-state', complete ? '✓ 已达成 · 奖励已结算' : '进行中')
      );
      item.append(heading, reward, description, progress, progressRow);
      return item;
    }));

    this.historyCount.textContent = archive.recentRuns.length ? `${archive.recentRuns.length} 局` : '尚无记录';
    if (!archive.recentRuns.length) {
      const empty = document.createElement('li');
      empty.className = 'archive-history-empty';
      const icon = textElement('span', 'archive-empty-icon', '👟');
      icon.setAttribute('aria-hidden', 'true');
      empty.append(
        icon,
        textElement('strong', 'archive-empty-title', '第一份战绩，等你写下'),
        textElement('p', 'archive-empty-description', '返回菜单开始冒险或无尽挑战，结算后即可在这里回顾成绩。')
      );
      this.history.replaceChildren(empty);
      return;
    }
    this.history.replaceChildren(...archive.recentRuns.map((run) => {
      const item = document.createElement('li');
      item.className = `archive-run${run.victory ? ' archive-run-victory' : ''}`;
      const header = document.createElement('div');
      header.className = 'archive-run-header';
      const route = `${WORLD_META[run.world].name} · ${run.mode === 'endless' ? '无尽' : `第 ${run.stage} 关`}`;
      header.append(
        textElement('strong', 'archive-run-route', route),
        textElement('span', 'archive-run-outcome', run.victory ? `${'★'.repeat(run.starsEarned)} 通关` : '本次止步')
      );
      const score = document.createElement('div');
      score.className = 'archive-run-score';
      score.append(
        textElement('span', 'archive-run-distance', `${numberFormat.format(run.distance)} m`),
        textElement('span', 'archive-run-income', `💀 +${numberFormat.format(run.earnedSkullies)}`)
      );
      const footer = document.createElement('div');
      footer.className = 'archive-run-footer';
      const time = textElement('time', 'archive-run-time', run.finishedAt > 0 ? timeFormat.format(run.finishedAt) : '时间未记录');
      if (run.finishedAt > 0) time.dateTime = new Date(run.finishedAt).toISOString();
      footer.append(textElement('span', 'archive-run-combo', `最高 ${run.maxCombo} 连击`), time);
      item.append(header, score, footer);
      return item;
    }));
  }
}
