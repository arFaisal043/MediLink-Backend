import bcrypt from "bcryptjs";
import {OAuth2Client, TokenPayload} from "google-auth-library";
import statusCode from "http-status";
import type { JwtPayload, SignOptions } from "jsonwebtoken";
import { AuthProvider, Role, UserStatus } from "../../../../generated/prisma/enums";
import config from "../../config";
import { prisma } from "../../lib/prisma";
import { CustomError } from "../../utils/customError";
import { jwtUtils } from "../../utils/jwt";
import type {
	IForgotPasswordPayload,
	IGoogleLoginPayload,
	ILoginUserPayload,
	IRegisterPatientPayload,
	IRequestUser,
	IResetPasswordPayload,
	IVerifyPatientPayload,
} from "./auth.interface";
import { googleClient } from "../../lib/google.auth";
import crypto from "crypto";
import { redisClient } from "../../lib/redis";
import { transporter } from "../../lib/nodemailer";
import ejs from 'ejs';
import path from "path";


const registerPatient = async (payload: IRegisterPatientPayload) => {
	const { name, password } = payload;
	const email = payload.email.trim().toLowerCase(); // trim() -> remove white space

	if (!email) {
		console.log("Email is required");
	}

	// _________ Is user exist or not?
	// prisma.user -> from prisma model
	const isUserExists = await prisma.user.findUnique({
		where: { email },
	});

	if (isUserExists) {
		throw new CustomError(
			"User with this email already exists",
			statusCode.BAD_REQUEST,
		);
	}

	// _________ Hash Password
	const hashPassword = await bcrypt.hash(
		password,
		Number(config.bcrypt_salt_rounds) || 10,
	);


	// ________ Store -> 1) Create otp and 2) user data on Redis _________________________

	// 1. Create otp
	const otp = crypto.randomInt(111111, 1000000).toString();

	const otpKey = `patient-registration-otp:${email}`;

	await redisClient.set(otpKey, otp, {
		expiration: {
			type: "EX",
			value: 5 * 60
		}
	})

	// 2. User data
	const redisPatientDataPayload = {
		name,
		email,
		password: hashPassword,
		patient: payload.patient
	}

	const patientRegisterDataKey = `patient-registration-data:${email}`;

	await redisClient.set(patientRegisterDataKey, JSON.stringify(redisPatientDataPayload), {
		expiration: {
			type: "EX",
			value: 5 * 60
		}
	})



	// ________ Send OTP on Gmail _________________________

	// Email Template
	const templatePath = path.join(process.cwd(), "src/app/templates/verify-email.ejs");

	const html = await ejs.renderFile(templatePath, {
		appName: 'MediLink - Healthcare Solution',
  		userName: name,
  		userEmail: email,
		otp,
  		expiryTime: '5 minutes',
  		supportUrl: 'https://medilink.com/support'
	})

	// send OTP on email
	await transporter.sendMail({
		from: config.email_sender,
		to: email,
		subject: "Verify your email address",
		// html: `<h1>Your OTP is ${otp}</h1>`
		html
	})
};

const verifyPatientByEmail = async (payload: IVerifyPatientPayload) => {
	const email = payload.email.trim().toLowerCase(); 
	const otp = payload.otp;

	if (!email) {
		console.log("Email is required");
	}

	const patientRegisterDataKey = `patient-registration-data:${email}`;
	const otpKey = `patient-registration-otp:${email}`;

	// Fetch the pending registration and existing account status concurrently.
	const [getPatientPayload, isUserExists] = await Promise.all([
		redisClient.get(patientRegisterDataKey),
		prisma.user.findUnique({ where: { email } }),
	]);

	if (isUserExists?.emailVerified) {
		throw new CustomError("User Already Verified", statusCode.BAD_REQUEST);
	}

	if (!getPatientPayload) {
		if (isUserExists?.status === "BLOCKED") {
			throw new CustomError("User is Blocked!", statusCode.FORBIDDEN);
		}

		if (isUserExists?.isDeleted || isUserExists?.status === "DELETED") {
			throw new CustomError("User is Deleted!", statusCode.UNAUTHORIZED);
		}

		throw new CustomError("User Not Found!", statusCode.NOT_FOUND);
	}

	const redisOtp = await redisClient.get(otpKey);

	if(!redisOtp) {
		throw new CustomError("OTP Not Found!", statusCode.NOT_FOUND);
	}

	if(redisOtp !== otp) {
		throw new CustomError("OTP Not Match", statusCode.NOT_FOUND);
	}

	// parse bcz in redis data store into strigfy 
	const patientPayload = JSON.parse(getPatientPayload);



	// _________ Create user
	const createUser = await prisma.user.create({
		data: {
			name: patientPayload.name,
			email: patientPayload.email,
			password: patientPayload.password,
			role: Role.PATIENT,
			status: UserStatus.ACTIVE,
			emailVerified: true,
			patient: {
				create: { 
					...patientPayload.patient, 
					name: patientPayload.name, 
					email: patientPayload.email 
				},
			},
		},
		// for not show pass on response
		omit: { password: true },
		include: { patient: true },
	});

	await redisClient.del(otpKey);
	await redisClient.del(patientRegisterDataKey);

	// ________ Welcome Mail _________________________

	// Email Template
	const templatePath = path.join(process.cwd(), "src/app/templates/welcome.ejs");

	const html = await ejs.renderFile(templatePath, {
  		appName: 'MediLink - Healthcare Solution',
  		userName: patientPayload.name,
  		userEmail: patientPayload.email,
  		dashboardUrl: 'https://medilink.com/api/v1/dashboard',
  		supportEmail: 'support@medilink.com',
  		supportUrl: 'https://medilink.com/support',
  		steps: [                                   
    		'Complete your profile',
    		'Explore the dashboard',
    		'Book your first appointment'
  		]
	});

	// send OTP on email
	await transporter.sendMail({
		from: config.email_sender,
		to: email,
		subject: 'Welcome to MediLink - Healthcare Solution',
		html
	})

	const { patient, ...user } = createUser;

	const jwtPayload = {
		userId: user.id,
		name: user.name,
		email: user.email,
		role: user.role,
	};

	// _________ Create Access Token
	const accessToken = jwtUtils.createToken(
		jwtPayload,
		config.jwt_access_secret,
		config.jwt_access_expires_in as SignOptions,
	);

	// _________ Create Refresh Token
	const refreshToken = jwtUtils.createToken(
		jwtPayload,
		config.jwt_refresh_secret,
		config.jwt_refresh_expires_in as SignOptions,
	);

	return {
		user,
		patient,
		accessToken,
		refreshToken,
	};
}

const loginUser = async (payload: ILoginUserPayload) => {
	const { password } = payload;
	const email = payload.email.trim().toLowerCase();

	const user = await prisma.user.findUnique({
		where: { email },
	});

	if (!user) {
		throw new CustomError("User not found", statusCode.NOT_FOUND);
	}

	if (user.status === UserStatus.BLOCKED) {
		throw new CustomError("User is blocked", statusCode.FORBIDDEN);
	}

	if (user.isDeleted || user.status === UserStatus.DELETED) {
		throw new CustomError("User is deleted", statusCode.FORBIDDEN);
	}

	if (user.password === null && user.googleId !== null) {
    	throw new CustomError(
			"User Already Has Account Registered With Google. Try To Login With Google.", 
			statusCode.BAD_REQUEST)
  	}

	const isPasswordMatched = await bcrypt.compare(password, user.password as string);

	if (!isPasswordMatched) {
		throw new CustomError("Invalid credentials", statusCode.UNAUTHORIZED);
	}

	const jwtPayload = {
		userId: user.id,
		name: user.name,
		email: user.email,
		role: user.role,
	};

	const accessToken = jwtUtils.createToken(
		jwtPayload,
		config.jwt_access_secret,
		config.jwt_access_expires_in as SignOptions,
	);

	const refreshToken = jwtUtils.createToken(
		jwtPayload,
		config.jwt_refresh_secret,
		config.jwt_refresh_expires_in as SignOptions,
	);

	return {
		accessToken,
		refreshToken,
	};
};

const getMe = async (user: IRequestUser) => {
	const isUserExists = await prisma.user.findUnique({
		where: {
			id: user.userId,
		},
		include: {
			patient: true,
		},
		omit: {
			password: true,
		},
	});

	if (!isUserExists) {
		throw new CustomError("User not found", statusCode.NOT_FOUND);
	}

	return isUserExists;
};

const refreshToken = async (token: string) => {
	const verifiedRefreshToken = jwtUtils.verifyToken(
		token,
		config.jwt_refresh_secret,
	);

	if (!verifiedRefreshToken.success || !verifiedRefreshToken.data) {
		throw new CustomError(
			config.node_env === "development"
				? verifiedRefreshToken.error
				: "Invalid refresh token",
				statusCode.UNAUTHORIZED
		);
	}

	const data = verifiedRefreshToken.data as JwtPayload;

	const user = await prisma.user.findUnique({
		where: { id: data.userId },
	});

	if (!user || user.isDeleted || user.status !== UserStatus.ACTIVE) {
		throw new CustomError("User is inactive or not found", statusCode.UNAUTHORIZED);
	}

	const jwtPayload = {
		userId: user.id,
		name: user.name,
		email: user.email,
		role: user.role,
	};

	const accessToken = jwtUtils.createToken(
		jwtPayload,
		config.jwt_access_secret,
		config.jwt_access_expires_in as SignOptions,
	);

	const refreshToken = jwtUtils.createToken(
		jwtPayload,
		config.jwt_refresh_secret,
		config.jwt_refresh_expires_in as SignOptions,
	);

	return {
		accessToken,
		refreshToken,
	};
};

const googleLogin = async (payload: IGoogleLoginPayload) => {

	// 1. Verify the Google ID token
	let googleIdTokenPayload: TokenPayload | null | undefined = null;

	try {
		const ticket = await googleClient.verifyIdToken({
			idToken: payload.idToken,
			audience: config.google_client_id
		})

		googleIdTokenPayload = ticket.getPayload();
		// googleIdTokenPayload?.picture/name/email/etc..
	} catch (error) {
		console.log("Google ID Token Verification Failed.", error);
		throw new CustomError("Invalid or Expires Google Id Token", statusCode.UNAUTHORIZED);
	}

	if(!googleIdTokenPayload) {
		throw new CustomError("Invalid or Expires Google Id Token", statusCode.UNAUTHORIZED);
	}

	if(!googleIdTokenPayload.email) {
		throw new CustomError("Google Email Not Found", statusCode.BAD_REQUEST);
	}

	if(!googleIdTokenPayload.name) {
		throw new CustomError("Google Email User Name Not Found", statusCode.BAD_REQUEST);
	}

	// user already linked to Google
	const ifPatientExistWithGoogleAuth = await prisma.user.findUnique({
		where: {
			email: googleIdTokenPayload.email,
			role: Role.PATIENT,
			googleId: googleIdTokenPayload.sub
		}
	})

	let user = ifPatientExistWithGoogleAuth;

	// if patient not login with email credential, then check is login with google auth?
	if(!ifPatientExistWithGoogleAuth) {

		// email exists but only as a credential account
		const ifPatientExistWithCredentials = await prisma.user.findUnique({
			where: {
				email: googleIdTokenPayload.email,
				role: Role.PATIENT,
				authProvider: AuthProvider.CREDENTIAL
			}
		})

		if(ifPatientExistWithCredentials) {

			if (!ifPatientExistWithCredentials.emailVerified) {
        		throw new CustomError("Email Not Verified", statusCode.FORBIDDEN);
      		}

			if(ifPatientExistWithCredentials.status === UserStatus.BLOCKED) {
				throw new CustomError("User is Blocked", statusCode.FORBIDDEN);
			}

			if(ifPatientExistWithCredentials.isDeleted || ifPatientExistWithCredentials.status === UserStatus.DELETED) {
				throw new CustomError("User is Deleted", statusCode.FORBIDDEN);
			}

			// when user register with google, they not have password
			if(user?.password === null && user.googleId !== null) {
				throw new CustomError(
					"User already has account registered with google. Try to login with google",
					statusCode.FORBIDDEN
				)
			}

			user = await prisma.user.update({
				where: {
					id: ifPatientExistWithCredentials.id
				},
				data: {
					googleId: googleIdTokenPayload.sub
				}
			})
		}
		else {
			// if user not registered by credential and also google auth

			user = await prisma.user.create({
				data: {
					name: googleIdTokenPayload.name,
					email: googleIdTokenPayload.email,
					role: Role.PATIENT,
					googleId: googleIdTokenPayload.sub,
					authProvider: AuthProvider.GOOGLE,
					emailVerified: true,
					patient: {
						create: {
							name: googleIdTokenPayload.name,
							email: googleIdTokenPayload.email,
						}
					}
				}
			})

			// ________ Welcome Mail _________________________

			// Email Template
			const templatePath = path.join(process.cwd(), "src/app/templates/welcome.ejs");

			const html = await ejs.renderFile(templatePath, {
  				appName: 'MediLink - Healthcare Solution',
  				userName: user.name,
  				userEmail: user.email,
  				dashboardUrl: 'https://medilink.com/api/v1/dashboard',
  				supportEmail: 'support@medilink.com',
  				supportUrl: 'https://medilink.com/support',
  				steps: [                                   
    				'Complete your profile',
    				'Explore the dashboard',
    				'Book your first appointment'
  				]
			});

			// send OTP on email
			await transporter.sendMail({
				from: config.email_sender,
				to: user.email,
				subject: 'Welcome to MediLink - Healthcare Solution',
				html
			})
		}
	}

	if(!user) {
		throw new CustomError("User not found", statusCode.NOT_FOUND);
	}

	if(user.status === UserStatus.BLOCKED) {
		throw new CustomError("User is Blocked", statusCode.FORBIDDEN);
	}

	if(user.isDeleted || user.status === UserStatus.DELETED) {
		throw new CustomError("User is Deleted", statusCode.FORBIDDEN);
	}

	const jwtPayload = {
		userId: user.id,
		name: user.name,
		email: user.email,
		role: user.role,
	};

	const accessToken = jwtUtils.createToken(
		jwtPayload,
		config.jwt_access_secret,
		config.jwt_access_expires_in as SignOptions,
	);

	const refreshToken = jwtUtils.createToken(
		jwtPayload,
		config.jwt_refresh_secret,
		config.jwt_refresh_expires_in as SignOptions,
	);

	return {
		accessToken,
		refreshToken,
	};
}

const forgotPassword = async (payload: IForgotPasswordPayload) => {
	const {email} = payload;

	const isUserExists = await prisma.user.findUnique({
		where: {email}
	});

	if(!isUserExists) {
		throw new CustomError("User Not Found!", statusCode.NOT_FOUND);
	}

	if(isUserExists.status === "BLOCKED") {
		throw new CustomError("User is Blocked!", statusCode.FORBIDDEN);
	}

	if(!isUserExists.emailVerified) {
		throw new CustomError("User is Not Verified!", statusCode.FORBIDDEN);
	}

	if(isUserExists.isDeleted || isUserExists.status === "DELETED") {
		throw new CustomError("User is Deleted!", statusCode.UNAUTHORIZED);
	}
	
	if(isUserExists.googleId && isUserExists.authProvider === "GOOGLE") {
		throw new Error("User has Account with Google");
	}

	// Random 6 Digit Generate using crypto (min <= n < max)
	const otp = crypto.randomInt(111111, 1000000).toString(); // 111111 <= n < 999999 (1000000-1)

	const key = `forgot-password-otp:${isUserExists.email}`;

	// Redis OTP set
	await redisClient.set(key, otp, {
		expiration: {
			type: "EX",
			value: 5 * 60
		}
	});

	// Email Template
	const templatePath = path.join(process.cwd(), "src/app/templates/forgot-password.ejs");

	const html = await ejs.renderFile(templatePath, {
		appName: 'MediLink - Healthcare Solution',
  		userName: isUserExists.name,
  		userEmail: isUserExists.email,
  		otp: otp,            
  		expiryTime: '5 minutes',
  		supportUrl: 'https://medilink.com/support'
	})

	// send email for Reset password OTP
	await transporter.sendMail({
		from: config.email_sender,
		to: isUserExists.email,
		subject: "Your Reset Password verification code",
		// html: `<h1>Your OTP is ${otp}</h1>`
		html
	})
}

const resetPassword = async (payload: IResetPasswordPayload) => {
	const {email, newPassword, confirmPassword, otp} = payload;

	const isUserExists = await prisma.user.findUnique({
		where: {email}
	});

	if(!isUserExists) {
		throw new CustomError("User Not Found!", statusCode.NOT_FOUND);
	}

	if(isUserExists.status === "BLOCKED") {
		throw new CustomError("User is Blocked!", statusCode.FORBIDDEN);
	}

	if(!isUserExists.emailVerified) {
		throw new CustomError("User is Not Verified!", statusCode.FORBIDDEN);
	}

	if(isUserExists.isDeleted || isUserExists.status === "DELETED") {
		throw new CustomError("User is Deleted!", statusCode.UNAUTHORIZED);
	}
	
	if(isUserExists.googleId && isUserExists.authProvider === "GOOGLE") {
		throw new Error("User has Account with Google");
	}

	// Redis OTP

	const key = `forgot-password-otp:${isUserExists.email}`;
 
	const redisOtp = await redisClient.get(key);

	if(!redisOtp) {
		throw new CustomError("OTP Not Found!", statusCode.NOT_FOUND);
	}

	if(redisOtp !== otp) {
		throw new CustomError("OTP Not Match", statusCode.NOT_FOUND);
	}

	if(newPassword !== confirmPassword) {
		throw new CustomError("Password should be same", statusCode.BAD_REQUEST);
	}

	// new pass hash
	const hashNewPassword = await bcrypt.hash(newPassword, Number(config.bcrypt_salt_rounds) || 10);

	// update user
	await prisma.user.update({
		where: {
			email: isUserExists.email
		},
		data: {
			password: hashNewPassword
		}
	})

	// After update user, delete opt
	await redisClient.del([key]);


	// email template
	const templatePath = path.join(process.cwd(), "src/app/templates/reset-password.ejs");

	const html = await ejs.renderFile(templatePath, {
		appName: 'MediLink - Healthcare Solution',
  		userName: isUserExists.name,
  		userEmail: isUserExists.email,
		changedAt: new Date().toUTCString(),
  		supportEmail: 'support@medilink.com',
  		supportUrl: 'https://medilink.com/support'
	})


	// send email for Reset password OTP
	await transporter.sendMail({
		from: config.email_sender,
		to: isUserExists.email,
		subject: "Reset Password Successfully!",
		html
	})
}

export const AuthService = {
	registerPatient,
	verifyPatientByEmail,
	loginUser,
	getMe,
	refreshToken,
	googleLogin,
	forgotPassword,
	resetPassword
};
