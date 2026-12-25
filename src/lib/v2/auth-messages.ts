type AuthErrorLike = {
  code?: string
  status?: number
}

export function authErrorMessage(error: AuthErrorLike, fallback: string) {
  switch (error.code) {
    case 'invalid_credentials':
      return '이메일 또는 비밀번호가 올바르지 않습니다.'
    case 'email_not_confirmed':
      return '이메일 인증을 완료한 후 로그인해 주세요.'
    case 'weak_password':
      return '비밀번호가 보안 기준을 충족하지 않습니다. 더 강한 비밀번호를 사용해 주세요.'
    case 'user_already_exists':
    case 'email_exists':
      return '이미 가입된 이메일입니다. 로그인해 주세요.'
    case 'email_address_invalid':
      return '올바른 이메일 주소를 입력해 주세요.'
    case 'signup_disabled':
      return '현재 회원가입을 사용할 수 없습니다.'
    case 'user_banned':
      return '현재 이 계정으로 로그인할 수 없습니다.'
    case 'over_request_rate_limit':
    case 'over_email_send_rate_limit':
      return '요청이 너무 많습니다. 잠시 후 다시 시도해 주세요.'
    case 'captcha_failed':
      return '보안 확인에 실패했습니다. 다시 시도해 주세요.'
    default:
      if (error.status === 429) return '요청이 너무 많습니다. 잠시 후 다시 시도해 주세요.'
      return fallback
  }
}

