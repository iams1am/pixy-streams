import assert from "node:assert/strict";
import test from "node:test";

import {
  bookGenres,
  comparableTitle,
  gutenbergIdFromUrl,
  isReferenceWork,
  personName,
  splitTitle,
} from "./sources/books.mjs";
import { validateCatalogue } from "./lib/catalogue-validation.mjs";

test("personName turns catalogue names into display names", () => {
  assert.equal(personName("Austen, Jane"), "Jane Austen");
  assert.equal(personName("Doyle, Arthur Conan"), "Arthur Conan Doyle");
  assert.equal(personName("Wells, H. G. (Herbert George)"), "H. G. Wells");
  assert.equal(personName("Homer"), "Homer");
});

test("splitTitle keeps the main title and remembers the full one", () => {
  assert.deepEqual(splitTitle("Frankenstein; Or, The Modern Prometheus"), {
    title: "Frankenstein",
    full: "Frankenstein; Or, The Modern Prometheus",
  });
  assert.equal(splitTitle("Moby Dick;\r\nOr, The Whale").title, "Moby Dick");
  assert.equal(splitTitle("Pride and Prejudice").title, "Pride and Prejudice");
});

test("bookGenres maps Gutenberg subjects to at most three friendly genres", () => {
  const genres = bookGenres({
    subjects: ["Monsters -- Fiction", "Science fiction", "Gothic fiction", "Horror tales"],
    bookshelves: ["Category: Novels"],
  });
  assert.deepEqual(genres, ["Sci-Fi & Fantasy", "Horror", "Fiction"]);
  assert.deepEqual(bookGenres({ subjects: [], bookshelves: [] }), ["Classic"]);
});

test("reference works are filtered out of the shelves", () => {
  assert.equal(isReferenceWork({ title: "Chambers's Twentieth Century Dictionary (part 1 of 4: A-D)" }), true);
  assert.equal(isReferenceWork({ title: "A Room with a View", subjects: ["Love stories"] }), false);
});

test("audiobook matching ignores articles, punctuation and version labels", () => {
  assert.equal(comparableTitle("The Adventures of Sherlock Holmes"), comparableTitle("Adventures of Sherlock Holmes (version 2)"));
  assert.notEqual(comparableTitle("Dracula"), comparableTitle("Dracula's Guest"));
  assert.equal(gutenbergIdFromUrl("http://www.gutenberg.org/etext/1342"), 1342);
  assert.equal(gutenbergIdFromUrl("https://www.gutenberg.org/ebooks/84"), 84);
  assert.equal(gutenbergIdFromUrl("https://example.com/book"), null);
});

test("book catalogue validation rejects off-site reading and audio links", () => {
  const book = (extra) => ({
    count: 1,
    source: "Project Gutenberg",
    items: [{ id: "gutenberg-1", slug: "one", title: "One", kind: "book", source: "Project Gutenberg", ...extra }],
  });
  assert.equal(validateCatalogue("books", book({ read_url: "https://www.gutenberg.org/ebooks/1.html.images" })).ok, true);
  assert.equal(validateCatalogue("books", book({ read_url: "https://evil.example/ebooks/1" })).ok, false);
  assert.equal(
    validateCatalogue("books", book({ audiobook: { sections: [{ url: "http://archive.org/download/x/1.mp3" }] } })).ok,
    false,
  );
  assert.equal(
    validateCatalogue("books", book({ audiobook: { sections: [{ url: "https://www.archive.org/download/x/1.mp3" }] } })).ok,
    true,
  );
});
