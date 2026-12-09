import { normalizeMilestone } from '#server/utils/milestone-utils';
import { executeGitHubRequest, extractMilestoneRouteParams } from '#server/utils/repo-route-utils';

export default definePrivateApiCoalescedEventHandler(async (event) => {
  const { owner, repo, milestoneNumber } = extractMilestoneRouteParams(event);

  return executeGitHubRequest(
    event,
    async (octokit) => {
      const { data } = await octokit.request(
        'GET /repos/{owner}/{repo}/milestones/{milestone_number}',
        {
          owner,
          repo,
          milestone_number: milestoneNumber,
        }
      );

      return normalizeMilestone(data);
    },
    'Failed to fetch milestone'
  );
});
