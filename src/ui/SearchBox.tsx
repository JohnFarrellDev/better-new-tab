import { useState, type FormEvent, type RefObject } from 'react';
import { ENGINES, findEngine, promptKey, searchUrl } from '../search';
import type { SearchEngine } from '../types';

export function SearchBox({ defaultEngine, input }: { defaultEngine: SearchEngine; input: RefObject<HTMLInputElement | null> }) {
  const [text, setText] = useState('');
  /** Only for this search: the next new tab starts from the default again. */
  const [chosen, setChosen] = useState<SearchEngine | null>(null);
  const engine = findEngine(chosen ?? defaultEngine);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const query = text.trim();
    if (!query) return;
    if (engine.chat) {
      try {
        await browser.storage.session.set({ [promptKey(new URL(engine.page).hostname, query)]: Date.now() });
      } catch (error) {
        // The site still opens, with the prompt waiting to be sent by hand.
        console.error(error);
      }
    }
    location.assign(searchUrl(engine, query));
  };

  return (
    <search>
      <form className="search" onSubmit={(e) => void submit(e)}>
        <div className="quick-add">
          <input
            ref={input}
            aria-label={engine.chat ? `Ask ${engine.name}` : `Search ${engine.name}`}
            placeholder={engine.chat ? `Ask ${engine.name}` : `Search ${engine.name}`}
            autoComplete="off"
            enterKeyHint="go"
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
          <button type="submit" className="button">
            {engine.chat ? 'Ask' : 'Search'}
          </button>
        </div>
        <fieldset className="engines">
          <legend className="visually-hidden">Search with</legend>
          {ENGINES.map(({ id, name }) => (
            <label
              key={id}
              // After a mouse click, go back to typing. Arrow keys stay on the choices.
              onPointerUp={() => setTimeout(() => input.current?.focus())}
            >
              <input type="radio" name="engine" checked={id === engine.id} onChange={() => setChosen(id)} />
              <span>{name}</span>
            </label>
          ))}
        </fieldset>
      </form>
    </search>
  );
}
