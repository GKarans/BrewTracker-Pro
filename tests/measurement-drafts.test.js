import { beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('../src/store.js', () => ({ readMeasurementDraft: vi.fn(), writeMeasurementDraft: vi.fn() }));
import { readMeasurementDraft, writeMeasurementDraft } from '../src/store.js';
import { archiveRejected, clearMeasurementDraft, measurementDraftKey, saveMeasurementDraft } from '../src/measurement-drafts.js';

describe('measurement draft isolation and persistence ordering', () => {
  beforeEach(() => vi.resetAllMocks());
  it('isolates input by brewery, reset epoch, operator and batch', () => {
    const scope = { breweryId:'a', dataVersion:1, operatorId:'b', batchId:'c' };
    const keys = [measurementDraftKey(scope), ...Object.keys(scope).map((field) => measurementDraftKey({ ...scope, [field]: 'other' }))];
    expect(new Set(keys).size).toBe(5);
    expect(() => measurementDraftKey({ ...scope, operatorId:null })).toThrow();
  });
  it('waits for an in-flight write before deleting a submitted draft', async () => {
    let finish;
    writeMeasurementDraft.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; })).mockResolvedValue(undefined);
    const writing = saveMeasurementDraft('race', {values:{gravity:'1014'}});
    await vi.waitFor(() => expect(finish).toBeTypeOf('function'));
    const deleting = clearMeasurementDraft('race');
    expect(writeMeasurementDraft).toHaveBeenCalledTimes(1);
    finish();
    await Promise.all([writing, deleting]);
    expect(writeMeasurementDraft.mock.calls.at(-1)).toEqual(['race', null]);
  });
  it('can persist a later correction after a failed storage write', async () => {
    writeMeasurementDraft.mockRejectedValueOnce(new Error('quota')).mockResolvedValue(undefined);
    await expect(saveMeasurementDraft('retry', {values:{gravity:'1040'}})).rejects.toThrow('quota');
    await saveMeasurementDraft('retry', {values:{gravity:'1014'}});
    expect(writeMeasurementDraft.mock.calls.at(-1)[1].values.gravity).toBe('1014');
  });
  it('handles a stale rejected-draft value that is not an array', async () => {
    readMeasurementDraft.mockResolvedValueOnce(undefined);
    await expect(archiveRejected({entity:'measurementGroup',draftKey:'legacy',id:'event'},'rejected')).resolves.toBeUndefined();
    expect(writeMeasurementDraft).toHaveBeenCalledWith('rejected:legacy', [{entity:'measurementGroup',draftKey:'legacy',id:'event',reason:'rejected'}]);
  });
});
