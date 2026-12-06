import { describe, expect, it } from 'vitest';
import { startWeights } from '../../src/lib/weights';

const W0 = [0.28, 0.22, 0.16, 0.12, 0.07, 0.10, 0.05];
const GROUP = [0.2133, 0.2008, 0.1515, 0.1263, 0.0934, 0.1138, 0.1009];

describe('weights the screens start with', () => {
  it("takes the experts' group weights while the source is the AHP answers", () => {
    expect(startWeights('ahp', W0, GROUP)).toEqual(GROUP);
  });
  it('leaves weights alone that the user set with the sliders', () => {
    expect(startWeights('slider', W0, GROUP)).toBeNull();
  });
  it('leaves weights alone that were learned from examples', () => {
    expect(startWeights('example', W0, GROUP)).toBeNull();
  });
  it('changes nothing when the group weights are already in use', () => {
    expect(startWeights('ahp', GROUP.slice(), GROUP)).toBeNull();
  });
  it('leaves the weights of a plan alone that was opened through a share link', () => {
    expect(startWeights('ahp', W0, GROUP, true)).toBeNull();
  });
  it('changes nothing while the group weights have not arrived', () => {
    expect(startWeights('ahp', W0, undefined)).toBeNull();
  });
});
