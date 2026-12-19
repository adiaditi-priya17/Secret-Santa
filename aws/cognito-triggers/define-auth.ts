interface CognitoSessionStep {
  challengeName: string;
  challengeResult: boolean;
}

interface DefineAuthEvent {
  request: { session: CognitoSessionStep[] };
  response: {
    issueTokens: boolean;
    failAuthentication: boolean;
    challengeName?: string;
  };
}

export const handler = async (event: DefineAuthEvent) => {
  const session = event.request.session ?? [];

  if (session.length === 0) {
    event.response.issueTokens = false;
    event.response.failAuthentication = false;
    event.response.challengeName = 'CUSTOM_CHALLENGE';
    return event;
  }

  const last = session[session.length - 1];
  if (last.challengeName === 'CUSTOM_CHALLENGE' && last.challengeResult) {
    event.response.issueTokens = true;
    event.response.failAuthentication = false;
    return event;
  }

  if (session.length >= 3) {
    event.response.issueTokens = false;
    event.response.failAuthentication = true;
    return event;
  }

  event.response.issueTokens = false;
  event.response.failAuthentication = false;
  event.response.challengeName = 'CUSTOM_CHALLENGE';
  return event;
};
