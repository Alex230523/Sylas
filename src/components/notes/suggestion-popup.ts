import type { SuggestionKeyDownProps, SuggestionProps } from "@tiptap/suggestion";

/**
 * Petite liste flottante pour les suggestions de l'éditeur ([[liens]] et
 * commandes « / »), sans bibliothèque d'interface (règle du projet) : un
 * <ul role="listbox"> posé sous le curseur, piloté au clavier (↑ ↓ Entrée
 * Échap) et à la souris. Les libellés passent par textContent : un titre
 * d'élément ne peut pas injecter de HTML.
 */
export type PopupItem = { label: string; hint?: string };

export function suggestionPopup<I extends PopupItem>(emptyText: string) {
  return () => {
    let root: HTMLUListElement | null = null;
    let props: SuggestionProps<I, I> | null = null;
    let selected = 0;

    const position = () => {
      const rect = props?.clientRect?.();
      if (!root || !rect) return;
      root.style.left = `${Math.max(8, Math.min(rect.left + window.scrollX, window.scrollX + window.innerWidth - 320))}px`;
      root.style.top = `${rect.bottom + window.scrollY + 6}px`;
    };

    const draw = () => {
      if (!root || !props) return;
      root.replaceChildren();
      if (!props.items.length) {
        const li = document.createElement("li");
        li.className = "suggest-empty";
        li.textContent = emptyText;
        root.append(li);
        return;
      }
      props.items.forEach((item, index) => {
        const li = document.createElement("li");
        li.setAttribute("role", "option");
        li.id = `suggest-${index}`;
        li.setAttribute("aria-selected", String(index === selected));
        const text = document.createElement("span");
        text.textContent = item.label;
        li.append(text);
        if (item.hint) {
          const hint = document.createElement("span");
          hint.className = "mono tiny muted";
          hint.textContent = item.hint;
          li.append(hint);
        }
        li.addEventListener("mousedown", (event) => {
          event.preventDefault();
          props?.command(item);
        });
        root!.append(li);
      });
      root.setAttribute("aria-activedescendant", `suggest-${selected}`);
    };

    return {
      onStart(next: SuggestionProps<I, I>) {
        props = next;
        selected = 0;
        root = document.createElement("ul");
        root.className = "suggest";
        root.setAttribute("role", "listbox");
        root.setAttribute("aria-label", "Suggestions");
        document.body.append(root);
        draw();
        position();
      },
      onUpdate(next: SuggestionProps<I, I>) {
        props = next;
        if (selected >= next.items.length) selected = 0;
        draw();
        position();
      },
      onKeyDown({ event }: SuggestionKeyDownProps) {
        if (!props) return false;
        if (event.key === "Escape") {
          root?.remove();
          root = null;
          return true;
        }
        if (!props.items.length) return false;
        if (event.key === "ArrowDown") {
          selected = (selected + 1) % props.items.length;
          draw();
          return true;
        }
        if (event.key === "ArrowUp") {
          selected = (selected - 1 + props.items.length) % props.items.length;
          draw();
          return true;
        }
        if (event.key === "Enter" || event.key === "Tab") {
          props.command(props.items[selected]!);
          return true;
        }
        return false;
      },
      onExit() {
        root?.remove();
        root = null;
        props = null;
      },
    };
  };
}
