import { normalizeMilestone, parseAssignIssueMilestoneBody } from '#server/utils/milestone-utils';
import { executeGitHubRequest, extractIssueRouteParams } from '#server/utils/repo-route-utils';

export default defineEventHandler(async (event) => {
  const { owner, repo, issueNumber } = extractIssueRouteParams(event);
  const milestone = parseAssignIssueMilestoneBody(await readBody(event).catch(() => null));

  return executeGitHubRequest(
    event,
    async (octokit) => {
      const { data } = await octokit.request('PATCH /repos/{owner}/{repo}/issues/{issue_number}', {
        owner,
        repo,
        issue_number: issueNumber,
        milestone,
      });

      return {
        milestone: data.milestone ? normalizeMilestone(data.milestone) : null,
      };
    },
    'Failed to update issue milestone'
  );
});
