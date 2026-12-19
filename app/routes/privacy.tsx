import { Link } from "react-router";
import type { Route } from "./+types/privacy";
import { SelfHostedLegal } from "~/components/marketing/SelfHostedLegal";

export const meta: Route.MetaFunction = () => [
  { title: "Privacy Policy · AutoBlog" },
  { name: "description", content: "Privacy for this self-hosted AutoBlog server." },
];

export default function Privacy() {
  return (
    <SelfHostedLegal title="Privacy" highlight="policy" lead="Who handles your data on this AutoBlog server.">
      <p>
        This AutoBlog server is run by an independent operator, who is the controller of the personal data it stores: account details, the sites you connect, generated posts, and visitor analytics for the blogs it hosts. The AutoBlog project does not receive any of it.
      </p>
      <p>
        Posts are written by an AI model chosen by the operator, or by the provider you connect in Settings. Text from your site and your drafts is sent to that provider to write posts.
      </p>
      <p>
        If you run this server: replace this page with your own privacy policy before you let other people sign up. Edit <strong>app/routes/privacy.tsx</strong>. See also the <Link to="/terms">terms page</Link>.
      </p>
    </SelfHostedLegal>
  );
}
