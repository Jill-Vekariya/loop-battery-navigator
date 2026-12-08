'use strict';

const { randomUUID } = require('node:crypto');
const { createState, decimal, fail, object, required } = require('./workflow.cjs');

const grams = weight => Math.round(weight * 1000);

function lotId(value) {
  const id = required(value, 'lot ID', 32).toUpperCase();
  if (!/^[A-Z0-9_-]{3,32}$/.test(id)) fail(422, 'Use a lot ID of 3 to 32 letters, numbers, underscores or hyphens.');
  return id;
}

function sourceList(input) {
  if (!Array.isArray(input.sources) || input.sources.length < 1 || input.sources.length > 10) {
    fail(422, 'Choose one to ten existing lots with their current revisions.');
  }
  const sources = input.sources.map(value => {
    const source = object(value);
    return { id: lotId(source.id), revision: source.revision };
  });
  if (new Set(sources.map(source => source.id)).size !== sources.length) fail(422, 'Choose each source lot once.');
  return sources;
}

function plan(sources, input, policy, now) {
  const split = input.kind === 'split';
  if (split ? sources.length !== 1 : input.kind !== 'merge' || sources.length < 2) {
    fail(422, 'Split one source lot or merge at least two source lots.');
  }
  if (!Array.isArray(input.outputs) || (split ? input.outputs.length < 2 || input.outputs.length > 10 : input.outputs.length !== 1)) {
    fail(422, 'A split requires two to ten new lots. A merge requires one new lot.');
  }
  const first = sources[0];
  const fields = state => [state.lot.supplier, state.lot.chemistry, state.receipt.contractRef, state.receipt.weightBasis];
  for (const source of sources) {
    if (source.lot.chemistry === 'Unknown' || source.receipt.packIds.length !== source.lot.expectedAssets) {
      fail(409, 'Complete pack identifiers and chemistry before changing lot membership.');
    }
    if (fields(source).some((value, index) => value !== fields(first)[index])) {
      fail(409, 'Source lots must share the same supplier, chemistry, contract and weight basis.');
    }
  }
  const parents = sources.map(source => source.lot.id);
  const inputPacks = sources.flatMap(source => source.receipt.packIds);
  const sourceByPack = new Map(sources.flatMap(source => source.receipt.packIds.map(id => [id, source.lot.id])));
  if (sourceByPack.size !== inputPacks.length) fail(409, 'The source lots share a pack identifier.');
  const id = randomUUID();
  const reference = required(input.reference, 'approved allocation reference');
  const reason = required(input.reason, 'allocation reason', 400);
  const receivedAt = sources.map(source => source.receipt.receivedAt).sort().at(-1);
  const allocated = new Set();
  const outputs = input.outputs.map(value => {
    const output = object(value);
    const nextId = lotId(output.id);
    const rawPacks = split ? output.packIds : inputPacks;
    if (!Array.isArray(rawPacks) || !rawPacks.length) fail(422, 'Assign at least one received pack to each new lot.');
    const packs = rawPacks.map(pack => required(pack, 'received pack ID', 64).toUpperCase());
    for (const pack of packs) {
      if (!sourceByPack.has(pack) || allocated.has(pack)) fail(422, 'Allocate every source pack exactly once.');
      allocated.add(pack);
    }
    const weight = split ? decimal(output.receivedKg, 'measured allocated net kilograms', 0.01, 1000000, 3)
      : sources.reduce((sum, source) => sum + grams(source.lot.intake.receivedKg), 0) / 1000;
    const next = createState({
      id: nextId, name: output.name, supplier: first.lot.supplier, chemistry: first.lot.chemistry,
      contractRef: first.receipt.contractRef, receivedAt, weightBasis: first.receipt.weightBasis, intakeRef: reference,
      receivedKg: weight, expectedAssets: packs.length, packIds: packs
    }, policy, now);
    const hasPack = pack => packs.includes(pack);
    next.lot.assessments = sources.flatMap(source => source.lot.assessments).filter(entry => hasPack(entry.input.id.toUpperCase()));
    next.reports = sources.flatMap(source => source.reports).filter(entry => hasPack(entry.assetId));
    next.navigatorLinks = sources.flatMap(source => source.navigatorLinks ?? []).filter(entry => hasPack(entry.assetId));
    next.lineage = { id, kind: input.kind, parents, reference };
    return next;
  });
  const resultIds = outputs.map(state => state.lot.id);
  if (new Set(resultIds).size !== resultIds.length || resultIds.some(id => parents.includes(id))) {
    fail(422, 'Each resulting lot needs a new and distinct identifier.');
  }
  if (allocated.size !== inputPacks.length) fail(422, 'Allocate every source pack exactly once.');
  const totalWeight = states => states.reduce((sum, source) => sum + grams(source.lot.intake.receivedKg), 0);
  if (totalWeight(sources) !== totalWeight(outputs)) fail(422, 'The measured allocations must reconcile to the source net weight to the gram.');
  return { id, parents, outputs, sourceByPack, reason, reference };
}

module.exports = { sourceList, plan };
