import unittest
from argon2.exceptions import VerifyMismatchError
from auth import PH, AuthError, password, email, profile


class AuthPolicyTests(unittest.TestCase):
    def test_password_boundaries(self):
        for secret in ('12345678','x'*21):
            self.assertEqual(password(secret),secret)
        for secret in ('', 'x'*7, 'x'*22, None, 12345678):
            with self.assertRaises(AuthError): password(secret)

    def test_hash_is_salted_and_not_plaintext(self):
        secret='example-20-chars-1234'
        first,second=PH.hash(secret),PH.hash(secret)
        self.assertTrue(first.startswith('$argon2id$'))
        self.assertNotEqual(first,second)
        self.assertNotIn(secret,first)
        self.assertTrue(PH.verify(first,secret))
        with self.assertRaises(VerifyMismatchError): PH.verify(first,'wrong-password')

    def test_email_and_profile(self):
        self.assertEqual(email('  USER@EXAMPLE.COM '),'user@example.com')
        with self.assertRaises(AuthError): email('invalid')
        for role in ('VISUALIZADOR','ADMINISTRADOR','SUPERADMIN'):
            self.assertEqual(profile({'email':'x@example.com','name':' Test ','role':role})[1],'Test')
        with self.assertRaises(AuthError): profile({'email':'x@example.com','name':'Test','role':'ROOT'})


if __name__=='__main__': unittest.main()
