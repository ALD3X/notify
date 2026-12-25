export const CSS = `
.bell {
  --bell-text: #17223e;
  --bell-muted: #5b6472;
  --bell-accent: #3ea2f7;
  --bell-count: #aa272b;
  --bell-border: #cbd2e3;
  --bell-background: #ffffff;
  --bell-hover: #f1f4f9;
  position: relative;
  display: inline-block;
  color: var(--bell-text);
  font-size: 0.9375rem;
  line-height: 1.45;
}
.bell button { border: 0; background: none; color: inherit; font: inherit; cursor: pointer; }
.bell-button {
  position: relative;
  display: grid;
  place-items: center;
  width: 2.75rem;
  height: 2.75rem;
  padding: 0;
  border-radius: 50%;
}
.bell .bell-button:hover, .bell .bell-more:hover { background: var(--bell-hover); }
.bell-count {
  position: absolute;
  top: 0.1rem;
  right: 0;
  min-width: 1.25rem;
  padding: 0 0.3rem;
  border-radius: 999px;
  background: var(--bell-count);
  color: #ffffff;
  font-size: 0.75rem;
  font-weight: 600;
  line-height: 1.25rem;
  text-align: center;
}
.bell-panel {
  position: absolute;
  z-index: 50;
  top: calc(100% + 0.4rem);
  right: 0;
  width: min(22rem, calc(100vw - 2rem));
  max-height: min(30rem, 70vh);
  overflow-y: auto;
  border: 1px solid var(--bell-border);
  border-radius: 12px;
  background: var(--bell-background);
  box-shadow: 0 10px 28px rgb(23 34 62 / 0.16);
}
.bell-panel ul { margin: 0; padding: 0; list-style: none; }
.bell-panel li + li { border-top: 1px solid var(--bell-border); }
.bell-item {
  display: grid;
  gap: 0.15rem;
  padding: 0.8rem 1rem;
  color: inherit;
  text-decoration: none;
  overflow-wrap: anywhere;
}
a.bell-item:hover { background: var(--bell-hover); }
.bell-item[data-new] { box-shadow: inset 3px 0 0 var(--bell-accent); }
.bell-item time, .bell-empty { color: var(--bell-muted); font-size: 0.8125rem; }
.bell-empty { margin: 0; padding: 1.25rem 1rem; }
.bell-more { width: 100%; padding: 0.8rem 1rem; font-weight: 600; }
.bell-hidden { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
`;
