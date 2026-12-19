import assert from "node:assert/strict";
import { test } from "node:test";
import {
  buildCaseExportJson,
  clearStoredEditsForCase,
  loadStoredEditsForCase,
  saveStoredEditsForCase,
} from "../src/lib/storage.ts";

function installMockSessionStorage() {
  const store = new Map();
  const mockStorage = {
    getItem: (key) => store.get(key) ?? null,
    setItem: (key, val) => {
      store.set(key, val);
    },
    removeItem: (key) => {
      store.delete(key);
    },
    clear: () => {
      store.clear();
    },
  };
  Object.defineProperty(globalThis, "window", {
    value: { sessionStorage: mockStorage },
    configurable: true,
    writable: true,
  });
  return store;
}

const sampleDraft = {
  market: "US",
  asin: "DEMO000001",
  seller: "S-82",
  capture: "C-02",
  row: "R-82",
  order_line: "L-41",
  inspection: "I-8",
};

const sampleVerification = {
  status: "hold",
  tone: "hold",
  reason_code: "ORDER_SELLER",
  heading: "Seller mismatch",
  explanation: "The draft names Birch (S-82). Order L-41 identifies Aster (S-17).",
  next_step: "Use order seller.",
  checked_draft: sampleDraft,
  failing_draft_fields: ["seller"],
  failing_source_paths: ["order.seller", "capture.offers.1"],
  supporting_source_paths: ["order.seller"],
  candidate_offer_row: null,
  cited_offer_index: 1,
  observed_values: {},
  primary_inspect_path: "order.seller",
  primary_inspect_label: "Inspect order",
  next_edits: [],
  checks: [],
};

test("session revisions persist per case and clear automatically on fixture version change", () => {
  installMockSessionStorage();

  const edit = {
    revision: 1,
    field: "seller",
    before: "S-82",
    after: "S-17",
    draft: { ...sampleDraft, seller: "S-17" },
    editedAt: "2026-12-19T00:00:00Z",
  };

  saveStoredEditsForCase("swapped", "v1", [edit]);
  assert.equal(loadStoredEditsForCase("swapped", "v1").length, 1);
  assert.equal(loadStoredEditsForCase("other_case", "v1").length, 0);

  // Fixture version bump must clear stale revisions
  assert.equal(loadStoredEditsForCase("swapped", "v2").length, 0);
  assert.equal(loadStoredEditsForCase("swapped", "v1").length, 0);

  saveStoredEditsForCase("swapped", "v2", [edit]);
  clearStoredEditsForCase("swapped");
  assert.equal(loadStoredEditsForCase("swapped", "v2").length, 0);
});

test("case export JSON contains immutable sources, revisions, and synthetic provenance", () => {
  const detail = {
    id: "swapped",
    title: "Swapped featured seller",
    item_title: "Arc pendant necklace",
    fixture_version: "2026.12-test",
    synthetic: true,
    execution_mode: "deterministic_offline",
    original_draft: sampleDraft,
    sources: {
      capture: null,
      order: null,
      inspection: null,
      capture_layout: "offer_table_v1",
      seller_directory: {},
    },
    source_references: {},
    verification: sampleVerification,
  };

  const history = [
    {
      revision: 0,
      label: "Original",
      field: null,
      before: null,
      after: null,
      draft: sampleDraft,
      verification: sampleVerification,
      editedAt: null,
    },
    {
      revision: 1,
      label: "Revision 1",
      field: "seller",
      before: "S-82",
      after: "S-17",
      draft: { ...sampleDraft, seller: "S-17" },
      verification: { ...sampleVerification, reason_code: "ROW_SELLER" },
      editedAt: "2026-12-19T00:00:00Z",
    },
  ];

  const exported = buildCaseExportJson(detail, history);
  assert.equal(exported.synthetic_data, true);
  assert.equal(exported.schema, "evidence-check.case-export.v1");
  assert.ok("immutable_sources" in exported);
  assert.ok("provenance" in exported);
  assert.equal(exported.revisions.length, 2);
  assert.equal(exported.revisions[1].changed_field, "draft.seller");
  assert.equal(exported.revisions[1].before, "S-82");
  assert.equal(exported.revisions[1].after, "S-17");
});
