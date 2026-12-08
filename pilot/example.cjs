'use strict';

const battery = require('../public/engine.js');
const { syntheticPolicy } = require('./seed.cjs');

function syntheticLot(now, { id = 'PILOT-L1042', pack = 'PILOT-PACK-1042' } = {}) {
  const procedure = syntheticPolicy.revision;
  const report = (fields = {}, testedAt = now) => ({
    filename: pack + '.json',
    content: Buffer.from(JSON.stringify({ input: { ...battery.samples.recycle, id: pack, ...fields } })).toString('base64'),
    testedAt, procedure, identityRef: 'FIXTURE-LABEL-1042',
    instrumentRef: 'FIXTURE-INSTRUMENT', conditions: 'Synthetic reference assessment',
    reason: 'Link the synthetic engineering report'
  });
  const basis = { currency: syntheticPolicy.currency, taxBasis: syntheticPolicy.taxBasis };
  return {
    intake: {
      id, name: 'Fleet pack returns', supplier: 'FIXTURE-FLEET', contractRef: 'FIXTURE-CONTRACT',
      chemistry: 'LFP', receivedKg: 240, expectedAssets: 1, packIds: [pack],
      intakeRef: 'FIXTURE-RECEIPT', segregationRef: 'FIXTURE-LOT-REVIEW',
      receivedAt: now, weightBasis: syntheticPolicy.weightBasis
    },
    report,
    cleared: { status: 'cleared', reference: 'FIXTURE-EHS', procedure, reason: 'Synthetic site review recorded' },
    held: { status: 'hold', reference: 'FIXTURE-EHS-HOLD', procedure, reason: 'Synthetic unresolved concern' },
    quote: { quoteRef: 'FIXTURE-QUOTE', quoteDate: now.slice(0, 10), quoteNet: 21600, acquisitionCost: 12500, additionalCost: 2600, ...basis },
    approve: { reviewRef: 'FIXTURE-DISPOSITION', procedure, reason: 'Synthetic approved recycling review' },
    handoff: {
      from: 'Demo receiving', to: 'Demo processing', destination: 'Demo internal processing',
      destinationRef: 'FIXTURE-DESTINATION', transferRef: 'FIXTURE-TRANSFER',
      dispatchKg: 240, dispatchedAt: now, weightBasis: syntheticPolicy.weightBasis
    },
    processing: {
      acceptedKg: 228, outputKg: '', acceptedAt: now, batchRef: 'FIXTURE-BATCH',
      acceptedRef: 'FIXTURE-RECIPIENT-WEIGHT', weightBasis: syntheticPolicy.weightBasis
    },
    settlement: {
      status: 'final', settlementRef: 'FIXTURE-SETTLEMENT', credit: 24500, fees: 3500,
      adjustment: -100, adjustmentRef: 'FIXTURE-CREDIT-ADVICE',
      acquisitionCost: 12500, additionalCost: 2800, ...basis,
      note: 'Recipient documented 12 kg less than dispatch. Finance reconciled accepted weight and the signed adjustment.'
    }
  };
}

module.exports = { syntheticLot };
