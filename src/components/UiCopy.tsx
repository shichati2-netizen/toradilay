"use client";

import { useEffect } from "react";
import { createUiCopyLookup, type UiCopy as Copy } from "@/lib/ui-copy";

export const UI_COPY_CHANGED = "kitvei-ui-copy-changed";

const attributes = ["title", "placeholder", "aria-label", "aria-valuetext", "alt"];
const excluded = "script,style,textarea,pre,code,[contenteditable],option:not([value]),[data-ui-copy-ignore]";

type Translation = { original: string; applied: string };

export function UiCopy() {
  useEffect(() => {
    const controller = new AbortController();
    const text = new WeakMap<Text, Translation>();
    const labels = new WeakMap<Element, Map<string, Translation>>();
    let lookup = createUiCopyLookup({});
    let generation = 0;

    function translate(current: string, previous?: Translation): Translation | undefined {
      if (!current || current.length > 2200) return undefined;
      const original = previous?.applied === current ? previous.original : current;
      const applied = lookup(original);
      return applied === original && original === current ? undefined : { original, applied };
    }

    function updateLabel(element: Element, attribute: string) {
      if (element.closest(excluded)) return;
      const current = element.getAttribute(attribute);
      const known = labels.get(element) ?? new Map<string, Translation>();
      const next = current === null ? undefined : translate(current, known.get(attribute));
      if (next) {
        known.set(attribute, next);
        labels.set(element, known);
        if (next.applied !== current) element.setAttribute(attribute, next.applied);
      } else {
        known.delete(attribute);
      }
    }

    function updateText(node: Text) {
      if (!node.parentElement || node.parentElement.closest(excluded)) return;
      const next = translate(node.data, text.get(node));
      if (next) {
        text.set(node, next);
        if (next.applied !== node.data) node.data = next.applied;
      } else {
        text.delete(node);
      }
    }

    function updateTree(node: Node) {
      if (node instanceof Text) {
        updateText(node);
      } else if (node instanceof Element && !node.closest(excluded)) {
        for (const attribute of attributes) if (node.hasAttribute(attribute)) updateLabel(node, attribute);
        const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
        for (let child = walker.nextNode(); child; child = walker.nextNode()) {
          if (child instanceof Text) updateText(child);
          else if (child instanceof Element) {
            for (const attribute of attributes) if (child.hasAttribute(attribute)) updateLabel(child, attribute);
          }
        }
      }
    }

    const observer = new MutationObserver((records) => {
      for (const record of records) {
        if (record.type === "attributes" && record.target instanceof Element && record.attributeName) {
          updateLabel(record.target, record.attributeName);
        } else if (record.type === "characterData" && record.target instanceof Text) {
          updateText(record.target);
        } else {
          for (const node of record.addedNodes) updateTree(node);
        }
      }
    });

    async function reload() {
      const request = ++generation;
      try {
        const response = await fetch("/api/ui-copy", { cache: "no-store", signal: controller.signal });
        if (!response.ok) return;
        const { copy } = await response.json() as { copy: Copy };
        if (request !== generation || controller.signal.aborted) return;
        observer.disconnect();
        lookup = createUiCopyLookup(copy);
        updateTree(document.body);
        if (Object.keys(copy).length) {
          observer.observe(document.body, {
            subtree: true,
            childList: true,
            characterData: true,
            attributeFilter: attributes,
          });
        }
      } catch {
        // The application can keep using the text already on screen.
      }
    }

    void reload();
    window.addEventListener(UI_COPY_CHANGED, reload);
    return () => {
      controller.abort();
      observer.disconnect();
      window.removeEventListener(UI_COPY_CHANGED, reload);
    };
  }, []);
  return null;
}
