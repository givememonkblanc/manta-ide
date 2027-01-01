# Try a local release

Copy this folder, including both dotfiles, into an empty directory outside the Manta checkout.
Install Node.js, then initialize a Git repository and commit all four project files and this guide.
Open that repository in Manta IDE. Everything here runs offline.

1. In My work, expand **From brief to launch**. Enter “Two open tasks, no private notes” as the acceptance criteria.
2. Create a safe copy. Review **Check & release commands**, select **Run fix once**, then run all checks.
3. The first QA test fails on a deliberate off-by-one error. The demo repair only corrects that line. A full second run checks the count, a 100,000-row fixture, private notes, empty boards and the build.
4. Approve deployment to write the static page to `.preview/index.html` in the selected copy. Open the file locally.
5. To simulate an incident, replace that generated file with the word `offline` and click **Check now**. Choose **Rollback** to restore the previous page. On the first deployment the fallback is a maintenance page.
6. Review the receipts in History. Use **Review & merge** to apply the source change separately.

The exercise intentionally uses a local file as the deployment destination. Supply your own commands to deploy to a real environment.
