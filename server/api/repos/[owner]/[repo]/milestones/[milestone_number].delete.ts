import { executeGitHubRequest, extractMilestoneRouteParams } from '#server/utils/repo-route-utils';

export default defineEventHandler(async (event) => {
  const { owner, repo, milestoneNumber } = extractMilestoneRouteParams(event);

  return executeGitHubRequest(
    event,
    async (octokit) => {
      await octokit.request('DELETE /repos/{owner}/{repo}/milestones/{milestone_number}', {
        owner,
        repo,
        milestone_number: milestoneNumber,
      });

      return { deleted: true };
    },
    'Failed to delete milestone'
  );
});
