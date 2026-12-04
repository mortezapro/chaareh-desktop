import { Route } from "@tanstack/react-router";
import { rootRoute } from "./root";
import AccountPage from "@/pages/account";

export const accountRoute = new Route({
  getParentRoute: () => rootRoute,
  path: "/account/$section",
  component: function AccountRoutePage() {
    const { section } = accountRoute.useParams();
    return <AccountPage section={section} />;
  },
});
