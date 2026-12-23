/**
 * 時間戳工具模組
 */

/**
 * 獲取時間戳工具程式碼
 * @returns {string} 時間戳工具 JavaScript 程式碼
 */
export function getTimestampToolCode() {
	return `
    // ==================== 時間戳工具 ====================

    let currentPeriod = 30;
    let timestampFrame = null;
    let timestampActive = false;
    let lastTimestampSecond = null;
    let lastTimestampPeriod = null;

    function stopTimestampAnimation() {
      if (timestampFrame !== null) {
        cancelAnimationFrame(timestampFrame);
        timestampFrame = null;
      }
    }

    function animateTimestamp() {
      timestampFrame = null;
      if (!timestampActive || document.hidden) return;
      updateTimestamp();
      timestampFrame = requestAnimationFrame(animateTimestamp);
    }

    function startTimestampAnimation() {
      stopTimestampAnimation();
      if (timestampActive && !document.hidden) animateTimestamp();
    }

    document.addEventListener('visibilitychange', function() {
      if (document.hidden) {
        stopTimestampAnimation();
      } else {
        startTimestampAnimation();
      }
    });

    function showTimestampModal() {
      showModal('timestampModal', () => {
        timestampActive = true;
        // 設定預設週期
        setPeriod(30);
        startTimestampAnimation();
      });
    }

    function hideTimestampModal() {
      timestampActive = false;
      stopTimestampAnimation();
      hideModal('timestampModal');
    }

    function setPeriod(period) {
      currentPeriod = period;

      // 更新按鈕狀態 - 使用CSS類而不是內聯樣式
      const buttons = ['period30Btn', 'period60Btn', 'period120Btn'];
      const periods = [30, 60, 120];

      buttons.forEach((btnId, index) => {
        const btn = document.getElementById(btnId);
        if (period === periods[index]) {
          btn.classList.add('active');
        } else {
          btn.classList.remove('active');
        }
      });

      updateTimestamp();
    }

    function updateTimestamp() {
      const nowMs = Date.now();
      const now = Math.floor(nowMs / 1000);
      const periodMs = currentPeriod * 1000;
      const remainingMs = periodMs - (nowMs % periodMs);
      const fraction = remainingMs / periodMs;
      const progressBar = document.getElementById('progressBar');
      // Continuous time, with an immediate reset at the next cycle. Transform
      // avoids a layout pass on every frame and does not interpolate backwards.
      progressBar.style.transform = 'scaleX(' + fraction + ')';

      // Text and accessibility values only change on second/period boundaries.
      if (now !== lastTimestampSecond || currentPeriod !== lastTimestampPeriod) {
        const remaining = Math.ceil(remainingMs / 1000);
        const remainingText = (typeof t === 'function' ? t('timestampSeconds', { seconds: remaining }) : null) || (remaining + 's');
        document.getElementById('currentTimestamp').textContent = now;
        document.getElementById('totpPeriod').textContent = (typeof t === 'function' ? t('timestampSeconds', { seconds: currentPeriod }) : null) || (currentPeriod + 's');
        document.getElementById('totpCounter').textContent = Math.floor(nowMs / periodMs);
        const remainingEl = document.getElementById('remainingTime');
        if (
          remainingEl &&
          typeof customElements !== 'undefined' &&
          typeof document.createElement === 'function' &&
          customElements.get('number-flow')
        ) {
          let flow = typeof remainingEl.querySelector === 'function' ? remainingEl.querySelector('number-flow') : null;
          const isInitial = !flow;
          if (!flow) {
            flow = document.createElement('number-flow');
            flow.format = { useGrouping: false };
            remainingEl.textContent = '';
            remainingEl.appendChild(flow);
          }
          flow.numberSuffix = remainingText.replace(String(remaining), '');
          flow.animated = !isInitial;
          flow.textContent = remainingText;
          flow.update(remaining);
          if (isInitial) flow.animated = true;
        } else if (remainingEl) {
          remainingEl.textContent = remainingText;
        }
        progressBar.setAttribute('aria-valuenow', String(Math.round(fraction * 100)));
        progressBar.setAttribute('aria-valuetext', remainingText);
        lastTimestampSecond = now;
        lastTimestampPeriod = currentPeriod;
      }
    }

`;
}
