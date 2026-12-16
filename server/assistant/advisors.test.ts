import { describe, expect, it } from 'vitest';
import { applyAdvisorDirective, findBuiltinAdvisor, listBuiltinAdvisors, parseAdvisorFile } from './advisors.js';

describe('server/assistant/advisors', () => {
  it('lists the four built-in advisors with Host as default', () => {
    const list = listBuiltinAdvisors();
    expect(list.map((a) => a.id)).toEqual(['host', 'red_team', 'first_principles', 'consistency']);
    expect(list.find((a) => a.isDefault)?.id).toBe('host');
    expect('turnDirective' in list[0]!).toBe(false);
  });

  it('leaves the message untouched for default Host or null', () => {
    expect(applyAdvisorDirective(null, 'Hello')).toEqual({ modelMessage: 'Hello', speakerAgentId: null });
    expect(applyAdvisorDirective('host', 'Hello')).toEqual({ modelMessage: 'Hello', speakerAgentId: null });
    expect(applyAdvisorDirective('unknown', 'Hello')).toEqual({ modelMessage: 'Hello', speakerAgentId: null });
  });

  it('prepends the advisor directive and tags speakerAgentId for specialist advisors', () => {
    const red = findBuiltinAdvisor('red_team');
    expect(red?.name).toBe('Red Team');
    const result = applyAdvisorDirective('red_team', 'Review this pricing model');
    expect(result.speakerAgentId).toBe('red_team');
    expect(result.modelMessage).toContain('[Advisor turn: Red Team]');
    expect(result.modelMessage).toContain('Review this pricing model');
  });

  it('parses custom .agent/advisors/*.md frontmatter and body into a live advisor', () => {
    const parsed = parseAdvisorFile(
      'channel-partner',
      `---\nname: Channel Partner\nrole: Skeptical distributor\ncolor: "#16a34a"\ndescription: Challenges pricing from a distributor view\n---\n\n# Channel Partner\n\nAsk tough margin questions.`,
    );
    expect(parsed.id).toBe('channel_partner');
    expect(parsed.name).toBe('Channel Partner');
    expect(parsed.role).toBe('Skeptical distributor');
    expect(parsed.color).toBe('#16a34a');
    expect(parsed.turnDirective).toContain('Ask tough margin questions.');
  });
});
