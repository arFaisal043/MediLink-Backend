import { NextFunction, Request, Response, Router } from "express";
import { AuthController } from "./auth.controller";
import { auth } from "../../middleware/auth.middleware";
import { Role } from "../../../../generated/prisma/enums";
import { ForgotPasswordZodSchema, PatientEmailVerifyZodSchema, PatientLoginZodSchema, PatientRegisterZodSchema, ResetPasswordZodSchema } from "./auth.validation";
import { catchAsync } from "../../utils/catchAsync";
import z from "zod";
import { validateRequest } from "../../middleware/validateRequest";

const router = Router();

router.post("/register", validateRequest(PatientRegisterZodSchema), AuthController.registerPatient);

router.post("/verify-email", validateRequest(PatientEmailVerifyZodSchema), AuthController.verifyPatientByEMail);

router.post("/login", validateRequest(PatientLoginZodSchema), AuthController.loginUser);

router.get(
	"/me",
	auth(Role.ADMIN, Role.DOCTOR, Role.PATIENT, Role.SUPER_ADMIN),
	AuthController.getMe,
);

router.post("/refresh-token", AuthController.refreshToken);

router.post("/google", AuthController.googleLogin);

router.post("/forgot-password", validateRequest(ForgotPasswordZodSchema), AuthController.forgotPassword);

router.post("/reset-password", validateRequest(ResetPasswordZodSchema), AuthController.resetPassword);

export const AuthRoutes = router;